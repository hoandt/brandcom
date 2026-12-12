import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { dispatchOrderWebhooks } from "@/lib/order-webhooks";
import { getOrderWebhookDestination } from "@/lib/order-webhook-config";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const secret = process.env.ORDER_WEBHOOK_DISPATCH_SECRET;
  if (!secret) return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });

  const hash = (value: string) => createHash("sha256").update(value).digest();
  const authorization = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(hash(authorization), hash(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const destination = await getOrderWebhookDestination();
    if (!destination) return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
    const counts = await dispatchOrderWebhooks(destination);
    return NextResponse.json(counts, { status: counts.errors ? 500 : 200 });
  } catch {
    return NextResponse.json({ error: "DISPATCH_FAILED" }, { status: 500 });
  }
}
