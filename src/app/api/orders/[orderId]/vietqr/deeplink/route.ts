import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveOrderBankAction } from "@/lib/order-bank-link.server";
import { noStoreHeaders as headers } from "@/lib/storefront-cache";
import { getStorefrontCustomer } from "@/lib/storefront-order-access";
import { vietQrAppId, vietQrAppPlatform } from "@/lib/vietqr-bank-apps";
import { checkoutRequestOrigin } from "@/lib/vietqr-checkout-navigation";

export const runtime = "nodejs";

const inputSchema = z.object({
  appId: vietQrAppId,
  platform: vietQrAppPlatform,
  expectedAmount: z.number().int().positive(),
}).strict();
const failure = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return failure("FORBIDDEN", 403);
  try {
    const customer = await getStorefrontCustomer();
    if (!customer) return failure("UNAUTHORIZED", 401);
    const { orderId } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return failure("ORDER_NOT_FOUND", 404);
    const input = inputSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return failure("INVALID_BANK_SELECTION", 400);

    const result = await resolveOrderBankAction({
      orderId, customer, payerBank: input.data.appId, platform: input.data.platform,
      origin: checkoutRequestOrigin(request), expectedAmount: input.data.expectedAmount,
    });
    if ("error" in result) return failure(result.error, result.status);
    if (result.action.kind !== "prefilled") return failure("AUTOFILL_UNAVAILABLE", 422);

    return NextResponse.json({ url: result.action.href, type: 1, expiresAt: result.action.expiresAt ?? null }, { headers });
  } catch {
    return failure("DEEPLINK_UNAVAILABLE", 503);
  }
}
