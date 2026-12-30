import { createHash } from "node:crypto";
import { after } from "next/server";
import type { PancakeWebhookDelivery, Prisma } from "@/generated/prisma/client";
import { dispatchOrderWebhooksAfterResponse } from "@/lib/order-webhooks";
import { getPancakeWebhookShops, pancakeWebhookOrder, pancakeWebhookSecretHeader, type PancakeWebhookOrder } from "@/lib/pancake-webhook";
import { applyPancakeOrderStatus } from "@/lib/pancake-webhook-orders";
import { prisma } from "@/lib/prisma";

const swiftHubUrl = "https://api.swifthub.net/api/webhook/v1/Pancake/receive";
type DeliveryKey = Pick<PancakeWebhookDelivery, "eventId" | "target">;

export async function queuePancakeWebhook(shopId: number, raw: Uint8Array<ArrayBuffer>, order: PancakeWebhookOrder | null) {
  const eventId = createHash("sha256").update(String(shopId) + ":").update(raw).digest("hex");
  const jobs: Prisma.PancakeWebhookDeliveryCreateManyInput[] = [{ eventId, shopId, target: "SWIFTHUB", body: raw }];
  if (order) {
    jobs.push({ eventId, shopId, target: "ORDER_STATUS", body: Buffer.from(JSON.stringify(order)) });
  }
  // One insert commits both jobs. An exact redelivery cannot recreate a completed job.
  await prisma.pancakeWebhookDelivery.createMany({ data: jobs, skipDuplicates: true });
  return eventId;
}

function nextAttempt(attempt: number) {
  const delay = Math.min(3_600_000, 30_000 * 2 ** Math.min(attempt - 1, 7));
  return new Date(Date.now() + delay);
}

async function forwardToSwiftHub(job: PancakeWebhookDelivery, body: Uint8Array<ArrayBuffer>) {
  const shop = getPancakeWebhookShops()[job.shopId];
  if (!shop) throw new Error("Missing SwiftHub forwarding configuration");
  const headers = new Headers(shop.swiftHubHeaders);
  headers.delete(pancakeWebhookSecretHeader);
  headers.set("Content-Type", "application/json");
  headers.set("Idempotency-Key", job.eventId);
  const response = await fetch(swiftHubUrl, {
    method: "POST", headers, body, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(8_000),
  });
  await response.body?.cancel().catch(() => undefined);
  return response.status;
}

async function processDelivery(key: DeliveryKey) {
  const [job] = await prisma.pancakeWebhookDelivery.updateManyAndReturn({
    where: { ...key, nextAttemptAt: { lte: new Date() } },
    data: { attemptCount: { increment: 1 }, nextAttemptAt: new Date(Date.now() + 60_000) },
  });
  if (!job || !job.body) return "skipped";
  const where = { eventId_target: key, attemptCount: job.attemptCount };
  const complete = () => ({ completedAt: new Date(), nextAttemptAt: null, body: null });
  const retry = () => ({ nextAttemptAt: nextAttempt(job.attemptCount) });
  try {
    if (job.target === "SWIFTHUB") {
      const responseCode = await forwardToSwiftHub(job, job.body);
      const delivered = responseCode >= 200 && responseCode < 300;
      await prisma.pancakeWebhookDelivery.update({
        where, data: { ...(delivered ? complete() : retry()), responseCode, outcome: delivered ? "FORWARDED" : "HTTP_ERROR" },
      });
      return delivered ? "completed" : "retried";
    }

    const order = pancakeWebhookOrder.parse(JSON.parse(Buffer.from(job.body).toString("utf8")));
    const result = await prisma.$transaction(async tx => {
      const result = await applyPancakeOrderStatus(tx, order);
      await tx.pancakeWebhookDelivery.update({
        where, data: {
          ...(result.outcome === "AWAITING_LINK" ? retry() : complete()),
          outcome: result.outcome, orderId: result.orderId,
        },
      });
      return result;
    }, { isolationLevel: "Serializable" });
    if (result.webhookEventIds) dispatchOrderWebhooksAfterResponse(result.webhookEventIds);
    return result.outcome === "AWAITING_LINK" ? "retried" : "completed";
  } catch {
    // Fence completion and retries so an expired worker cannot overwrite its successor.
    await prisma.pancakeWebhookDelivery.updateMany({
      where: { ...key, attemptCount: job.attemptCount, completedAt: null },
      data: { ...retry(), outcome: job.target === "SWIFTHUB" ? "FORWARD_ERROR" : "ORDER_UPDATE_ERROR", responseCode: null },
    });
    return "retried";
  }
}

export async function dispatchPancakeWebhookDeliveries(eventId?: string) {
  const jobs = await prisma.pancakeWebhookDelivery.findMany({
    where: { eventId, nextAttemptAt: { lte: new Date() } },
    select: { eventId: true, target: true }, orderBy: { nextAttemptAt: "asc" }, take: 10,
  });
  const counts = { completed: 0, retried: 0, skipped: 0, errors: 0 };
  for (const result of await Promise.allSettled(jobs.map(processDelivery))) {
    if (result.status === "fulfilled") counts[result.value]++;
    else counts.errors++;
  }
  return counts;
}

export function dispatchPancakeWebhookAfterResponse(eventId: string) {
  try {
    after(async () => {
      try {
        const counts = await dispatchPancakeWebhookDeliveries(eventId);
        if (counts.retried || counts.errors) console.warn("[PANCAKE_WEBHOOK] Delivery pending", counts);
      } catch {
        console.error("[PANCAKE_WEBHOOK] Background dispatch failed");
      }
    });
  } catch {
    console.warn("[PANCAKE_WEBHOOK] Background dispatch unavailable, delivery queued");
  }
}
