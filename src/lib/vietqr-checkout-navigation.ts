export const bankAppReturnCookie = "auria-bank-app-order";
export const bankAppReturnPath = "/api/checkout/bank/return";

export function checkoutPaymentPath(locale: string, orderId: string) {
  return `/${locale}/checkout?paymentOrder=${encodeURIComponent(orderId)}`;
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
