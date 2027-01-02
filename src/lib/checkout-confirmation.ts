import { swiftHubEnabled } from "@/lib/swifthub-affiliate";

export const thankYouPath = "/checkout/thank-you";

export type PlacedOrder = {
  orderId: string;
  orderNumber: string;
  created: boolean;
  resumed?: boolean;
};

export function checkoutPaymentPath(locale: string, orderId: string, resumed = false) {
  const params = new URLSearchParams({ paymentOrder: orderId });
  if (resumed) params.set("resumed", "1");
  return `/${locale}/checkout?${params}`;
}

export function checkoutReceiptCookie(orderId: string) {
  return `auria-new-order-${orderId}`;
}

export function orderDetailsPath(locale: string, orderId: string) {
  return `/${locale}/account/orders/${encodeURIComponent(orderId)}`;
}

export function checkoutOrderPath(locale: string, order: PlacedOrder, paymentMethod?: string) {
  const isBankTransfer = paymentMethod === "VNPAY" || paymentMethod === "VIETQR";
  if (swiftHubEnabled && order.created) {
    const params = new URLSearchParams({ orderNumber: order.orderNumber });
    params.set(isBankTransfer ? "paymentOrder" : "orderId", order.orderId);
    return `/${locale}${thankYouPath}?${params}`;
  }
  return isBankTransfer
    ? checkoutPaymentPath(locale, order.orderId, order.resumed)
    : orderDetailsPath(locale, order.orderId);
}
