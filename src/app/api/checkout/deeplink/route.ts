import { NextResponse } from "next/server";
import { z } from "zod";
import { CassoDeeplinkError } from "@/lib/casso-deeplink";
import { createCassoCheckoutDeeplink } from "@/lib/casso-vietqr.server";
import { getCheckoutBankPayment } from "@/lib/order-bank-link.server";
import { noStoreHeaders as headers } from "@/lib/storefront-cache";
import { getStorefrontCustomer } from "@/lib/storefront-order-access";
import { vietQrAppId, vietQrAppPlatform } from "@/lib/vietqr-bank-apps";
import { bankCheckoutReceiptSchema } from "@/lib/vietqr-checkout-navigation";

export const runtime = "nodejs";

const inputSchema = z.object({
  orderId: bankCheckoutReceiptSchema.shape.orderId,
  app: vietQrAppId,
  platform: vietQrAppPlatform,
}).strict();

const failure = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return failure("FORBIDDEN", 403);

  try {
    const customer = await getStorefrontCustomer();
    if (!customer) return failure("UNAUTHORIZED", 401);
    const input = inputSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return failure("INVALID_BANK_SELECTION", 400);

    const { orderId, app, platform } = input.data;
    const result = await getCheckoutBankPayment({ orderId, customer });
    if ("error" in result) return failure(result.error, result.status);
    if (!result.payment) return failure("PAYMENT_DETAILS_UNAVAILABLE", 409);

    const { recipient, amount } = result.payment;
    const deeplinkUrl = await createCassoCheckoutDeeplink({
      appId: app.toLowerCase(), platform, recipient, amount, note: recipient.transferContent,
    });
    return NextResponse.json({ deeplinkUrl }, { headers });
  } catch (error) {
    if (error instanceof CassoDeeplinkError) {
      const status = [400, 403, 429, 502, 503].includes(error.status) ? error.status : 502;
      return failure(error.code, status);
    }
    return failure("CASSO_DEEPLINK_UNAVAILABLE", 503);
  }
}
