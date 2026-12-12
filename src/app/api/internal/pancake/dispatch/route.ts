import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { dispatchPancakeOrders } from "@/lib/pancake-orders";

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
    const result = await dispatchPancakeOrders();
    if (!result.configured) return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 503 });
    return NextResponse.json(result, { status: result.errors ? 500 : 200 });
  } catch {
    return NextResponse.json({ error: "DISPATCH_FAILED" }, { status: 500 });
  }
}
