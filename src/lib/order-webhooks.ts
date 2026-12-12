import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { Prisma, type Order, type OrderItem, type OrderWebhookOutbox } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_STORE_SETTINGS, DEFAULT_TENANT_ID } from "@/lib/store-settings";
import { getOrderWebhookDestination } from "@/lib/order-webhook-config";
import { InvalidWebhookDestination, sendSignedOrderWebhook, type OrderWebhookDestination } from "@/lib/order-webhook-transport";

type StatusField = "orderStatus" | "paymentStatus";
type OrderSnapshot = Pick<Order, StatusField | "id" | "orderNumber" | "totalAmount" | "updatedAt" | "createdAt">;
type OrderEvent =
  | { type: "order.created" }
  | {
      type: "order.status_changed" | "order.payment_status_changed";
      change: { field: StatusField; from: string; to: string };
    };

type OrderWebhookOptions = {
  currency?: string;
  previous?: Pick<Order, StatusField>;
  items?: Pick<OrderItem, "sku" | "quantity" | "price">[];
};

type OrderWebhookEntry = OrderWebhookOptions & { order: OrderSnapshot };

function getOrderEvents(order: OrderSnapshot, previous: OrderWebhookOptions["previous"]) {
  const events: OrderEvent[] = [];
  if (!previous) {
    events.push({ type: "order.created" });
  } else {
    if (previous.orderStatus !== order.orderStatus) {
      events.push({
        type: "order.status_changed",
        change: { field: "orderStatus", from: previous.orderStatus, to: order.orderStatus },
      });
    }
    if (previous.paymentStatus !== order.paymentStatus) {
      events.push({
        type: "order.payment_status_changed",
        change: { field: "paymentStatus", from: previous.paymentStatus, to: order.paymentStatus },
      });
    }
  }
  return events;
}

export function enqueueOrderWebhooks(tx: Prisma.TransactionClient, order: OrderSnapshot, options: OrderWebhookOptions = {}) {
  return enqueueOrderWebhookBatch(tx, [{ order, ...options }]);
}

export async function enqueueOrderWebhookBatch(tx: Prisma.TransactionClient, entries: OrderWebhookEntry[]) {
  const pending = entries.map((entry) => ({ ...entry, events: getOrderEvents(entry.order, entry.previous) }))
    .filter(({ events }) => events.length > 0);
  if (!pending.length || !await getOrderWebhookDestination(tx)) return [];

  // Check before touching the optional schema. A failed statement inside this transaction would abort checkout.
  const [schema] = await tx.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('"OrderWebhookOutbox"') IS NOT NULL AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'Order' AND column_name = 'webhookVersion'
    ) AS ready
  `;
  if (!schema?.ready) {
    console.warn("[ORDER_WEBHOOK] Event skipped because the webhook migration is pending");
    return [];
  }

  const changedIds = pending.filter(({ previous }) => previous).map(({ order }) => order.id);
  const versions = changedIds.length ? await tx.$queryRaw<{ id: string; webhookVersion: number }[]>`
    UPDATE "Order" SET "webhookVersion" = "webhookVersion" + 1
    WHERE "id" IN (${Prisma.join(changedIds)})
    RETURNING "id", "webhookVersion"
  ` : [];
  const versionsById = new Map(versions.map(({ id, webhookVersion }) => [id, webhookVersion]));

  const defaultCurrency = pending.some(({ currency }) => currency === undefined)
    ? (await tx.storeSettings.findUnique({
        where: { tenantId: DEFAULT_TENANT_ID },
        select: { currency: true },
      }))?.currency ?? DEFAULT_STORE_SETTINGS.currency
    : DEFAULT_STORE_SETTINGS.currency;
  const outbox = [];
  for (const { order, previous, currency = defaultCurrency, items: suppliedItems, events } of pending) {
    const webhookVersion = previous ? versionsById.get(order.id) : 1;
    if (webhookVersion === undefined) throw new Error("Order missing while queuing webhook");
    const items = suppliedItems ?? await tx.orderItem.findMany({
      where: { orderId: order.id },
      orderBy: { id: "asc" },
      select: { sku: true, quantity: true, price: true },
    });
    const snapshot = {
      id: order.id,
      orderNumber: order.orderNumber,
      version: webhookVersion,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      currency,
      totalAmount: order.totalAmount.toFixed(),
      items: items.map(({ sku, quantity, price }) => ({ sku, quantity, unitPrice: price.toFixed() })),
    };

    for (const event of events) {
      const id = randomUUID();
      const occurredAt = event.type === "order.created" ? order.createdAt : order.updatedAt;
      outbox.push({
        id,
        orderId: order.id,
        orderVersion: webhookVersion,
        eventType: event.type,
        body: JSON.stringify({
          id,
          type: event.type,
          schemaVersion: 1,
          occurredAt: occurredAt.toISOString(),
          data: { order: snapshot, ...("change" in event ? { change: event.change } : {}) },
        }),
      });
    }
  }
  await tx.orderWebhookOutbox.createMany({ data: outbox });
  return outbox.map(({ id }) => id);
}

const MAX_ATTEMPTS = 8;
const LEASE_MS = 60_000;
const BATCH_SIZE = 10;

type DeliveryStatus = "delivered" | "retried" | "failed" | "skipped";

async function deliverOrderWebhook(event: OrderWebhookOutbox, destination: OrderWebhookDestination): Promise<DeliveryStatus> {
  const claim = {
    id: event.id,
    status: "PENDING" as const,
    attemptCount: event.attemptCount,
    nextAttemptAt: { lte: new Date() },
  };
  if (event.attemptCount >= MAX_ATTEMPTS) {
    const result = await prisma.orderWebhookOutbox.updateMany({
      where: claim,
      data: { status: "FAILED", lastError: "ATTEMPT_LIMIT" },
    });
    return result.count ? "failed" : "skipped";
  }

  const attemptCount = event.attemptCount + 1;
  // Move the due date past the lease and fence completion by attempt count.
  const result = await prisma.orderWebhookOutbox.updateMany({
    where: claim,
    data: { attemptCount, nextAttemptAt: new Date(Date.now() + LEASE_MS) },
  });
  if (!result.count) return "skipped";

  let responseCode: number | null = null;
  let blocked = false;
  try {
    responseCode = await sendSignedOrderWebhook(destination, event);
  } catch (error) {
    blocked = error instanceof InvalidWebhookDestination;
  }

  const delivery = responseCode !== null && responseCode >= 200 && responseCode < 300;
  const retryable = responseCode === null || responseCode === 408 || responseCode === 429 || responseCode >= 500;
  const retry = !blocked && retryable && attemptCount < MAX_ATTEMPTS;
  const delay = 30_000 * 2 ** (attemptCount - 1) + Math.floor(Math.random() * 15_000);
  const saved = await prisma.orderWebhookOutbox.updateMany({
    where: { id: event.id, status: "PENDING", attemptCount },
    data: {
      status: delivery ? "DELIVERED" : retry ? "PENDING" : "FAILED",
      responseCode,
      lastError: delivery ? null : blocked ? "INVALID_DESTINATION" : responseCode === null ? "NETWORK_ERROR" : "HTTP_ERROR",
      deliveredAt: delivery ? new Date() : null,
      nextAttemptAt: retry ? new Date(Date.now() + delay) : undefined,
    },
  });
  if (!saved.count) return "skipped";
  if (delivery) return "delivered";
  return retry ? "retried" : "failed";
}

export async function dispatchOrderWebhooks(destination: OrderWebhookDestination, eventIds?: string[]) {
  const events = await prisma.orderWebhookOutbox.findMany({
    where: { status: "PENDING", nextAttemptAt: { lte: new Date() }, id: eventIds ? { in: eventIds } : undefined },
    orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }],
    take: BATCH_SIZE,
  });
  const counts = { delivered: 0, retried: 0, failed: 0, skipped: 0, errors: 0 };
  const results = await Promise.allSettled(events.map((event) => deliverOrderWebhook(event, destination)));
  for (const result of results) {
    if (result.status === "fulfilled") counts[result.value]++;
    else counts.errors++;
  }
  return counts;
}

export function dispatchOrderWebhooksAfterResponse(eventIds: string[]) {
  if (!eventIds.length) return;

  try {
    after(async () => {
      try {
        const destination = await getOrderWebhookDestination();
        if (!destination) return;
        const counts = await dispatchOrderWebhooks(destination, eventIds);
        if (counts.failed || counts.retried || counts.errors) {
          console.warn("[ORDER_WEBHOOK] Delivery needs attention", counts);
        }
      } catch {
        console.error("[ORDER_WEBHOOK] Background dispatch failed");
      }
    });
  } catch {
    console.warn("[ORDER_WEBHOOK] Background dispatch unavailable; events remain queued");
  }
}
