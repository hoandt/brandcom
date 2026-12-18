import { z } from "zod";
import { vietQrAppId, vietQrAppPlatform } from "@/lib/vietqr-bank-apps";

export const vietQrCheckoutKeyStorage = "auria-vietqr-checkout-key";
export const bankCheckoutCookie = "auria-bank-checkout-result";
export const bankAppReturnCookie = "auria-bank-app-order";
export const bankAppReturnPath = "/api/checkout/bank/return";

export const checkoutBankSelectionSchema = z.object({
  appId: vietQrAppId,
  name: z.string().trim().min(1).max(100),
  platform: vietQrAppPlatform,
  type: z.union([z.literal(1), z.literal(2)]),
});
export const bankCheckoutReceiptSchema = z.object({
  checkoutKey: z.string().regex(/^[a-f0-9]{32}$/),
  orderId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
});

export function checkoutPaymentPath(locale: string, orderId: string, resumed = false) {
  const params = new URLSearchParams({ paymentOrder: orderId });
  if (resumed) params.set("resumed", "1");
  return `/${locale}/checkout?${params}`;
}

export function resolveBankAppReturn(saved: string | undefined) {
  const match = /^(vi|en|th):([A-Za-z0-9_-]{1,128})$/.exec(saved ?? "");
  if (match) {
    const [, locale, orderId] = match;
    return {
      location: checkoutPaymentPath(locale, orderId),
      destination: `/${locale}/checkout`,
      outcome: "CHECKOUT" as const,
      orderId,
    };
  }

  const destination = "/vi/account/orders";
  return {
    location: destination,
    destination,
    outcome: saved === undefined ? "MISSING_CONTEXT" as const : "INVALID_CONTEXT" as const,
    orderId: null,
  };
}

export function checkoutRequestOrigin(request: Request) {
  const { protocol, host } = new URL(request.url);
  return request.headers.get("origin") ?? `${protocol}//${request.headers.get("host") ?? host}`;
}
