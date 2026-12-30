import { NextResponse } from "next/server";
import { authenticatePancakeWebhook, parsePancakeWebhook } from "@/lib/pancake-webhook";
import { dispatchPancakeWebhookAfterResponse, queuePancakeWebhook } from "@/lib/pancake-webhook-deliveries";
import { readRequestBody } from "@/lib/read-request-body";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  let authentication;
  try {
    authentication = authenticatePancakeWebhook(request.headers);
  } catch {
    return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
  }
  if (authentication.shopId === undefined) {
    return NextResponse.json({ error: authentication.error }, { status: authentication.status });
  }

  let raw, payload;
  try {
    raw = await readRequestBody(request, 4 * 1024 * 1024);
    if (!raw) return NextResponse.json({ error: "PAYLOAD_TOO_LARGE" }, { status: 413 });
    payload = parsePancakeWebhook(raw, authentication.shopId);
    if (payload.shopMismatch) return NextResponse.json({ error: "SHOP_MISMATCH" }, { status: 403 });
  } catch {
    return NextResponse.json({ error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  try {
    const id = await queuePancakeWebhook(authentication.shopId, raw, payload.order);
    dispatchPancakeWebhookAfterResponse(id);
    return NextResponse.json({ received: true });
  } catch {
    console.error("[PANCAKE_WEBHOOK] Could not persist delivery");
    return NextResponse.json({ error: "TEMPORARILY_UNAVAILABLE" }, { status: 503 });
  }
}
