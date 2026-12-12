import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-authorization";
import { getOrderWebhookDestination, loadOrderWebhookSettings, orderWebhookSettingsSchema, saveOrderWebhookSettings } from "@/lib/order-webhook-config";
import type { OrderWebhookTestResult } from "@/lib/order-webhook-settings";
import { InvalidWebhookDestination, sendSignedOrderWebhook } from "@/lib/order-webhook-transport";
import { noStoreHeaders } from "@/lib/storefront-cache";

export const runtime = "nodejs";

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStoreHeaders });
}

export async function GET() {
  const denial = await requireAdminApi();
  if (denial) return denial;
  try {
    return NextResponse.json(await loadOrderWebhookSettings(), { headers: noStoreHeaders });
  } catch {
    return failure("loadFailed", 500);
  }
}

export async function PUT(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const parsed = orderWebhookSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return failure("invalidInput", 400);

  try {
    const result = await saveOrderWebhookSettings(parsed.data);
    if ("error" in result) return failure(result.error, result.error === "conflict" ? 409 : 400);
    return NextResponse.json(result.settings, { headers: noStoreHeaders });
  } catch {
    return failure("saveFailed", 500);
  }
}

export async function POST() {
  const denial = await requireAdminApi();
  if (denial) return denial;
  try {
    const destination = await getOrderWebhookDestination(undefined, true);
    if (!destination) return failure("testNotConfigured", 400);
    const id = randomUUID();
    const body = JSON.stringify({
      id,
      type: "webhook.test",
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      data: { message: "Auria webhook connection test" },
    });
    const start = performance.now();
    let outcome: OrderWebhookTestResult["outcome"];
    let status: number | null = null;
    try {
      status = await sendSignedOrderWebhook(destination, { id, body });
      outcome = status >= 200 && status < 300 ? "delivered" : "httpError";
    } catch (error) {
      outcome = error instanceof InvalidWebhookDestination ? "invalidDestination" : "networkError";
    }
    return NextResponse.json({ id, status, outcome, durationMs: Math.round(performance.now() - start) } satisfies OrderWebhookTestResult, { headers: noStoreHeaders });
  } catch {
    return failure("testFailed", 500);
  }
}
