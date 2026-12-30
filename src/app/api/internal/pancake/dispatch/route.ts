import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { dispatchPancakeOrders } from "@/lib/pancake-orders";
import { dispatchPancakeWebhookDeliveries } from "@/lib/pancake-webhook-deliveries";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const secret = process.env.ORDER_WEBHOOK_DISPATCH_SECRET;
  if (!secret) return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });

  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(hash(request.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  try {
    const [result, webhooks] = await Promise.all([
      dispatchPancakeOrders(),
      process.env.PANCAKE_WEBHOOK_SHOPS?.trim() ? dispatchPancakeWebhookDeliveries() : null,
    ]);
    if (!result.configured && !webhooks) return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
    return NextResponse.json({ ...result, ...(webhooks && { webhooks }) }, { status: result.errors || webhooks?.errors ? 500 : 200 });
  } catch {
    return NextResponse.json({ error: "DISPATCH_FAILED" }, { status: 500 });
  }
}
