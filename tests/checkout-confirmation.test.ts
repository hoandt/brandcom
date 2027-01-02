import assert from "node:assert/strict";
import { test } from "node:test";
import { checkoutOrderPath } from "../src/lib/checkout-confirmation";
import { resolveBankAppReturn } from "../src/lib/vietqr-checkout-navigation";

const order = { orderId: "order-12", orderNumber: "ORD-123", created: true };

test("new COD and VietQR orders carry the merchant order number on the same thank-you path", () => {
  for (const [method, idField] of [["Cash on Delivery", "orderId"], ["VNPAY", "paymentOrder"]]) {
    const url = new URL(checkoutOrderPath("vi", order, method), "https://auria.fit");
    assert.equal(url.pathname, "/vi/checkout/thank-you");
    assert.equal(url.searchParams.get("orderNumber"), order.orderNumber);
    assert.equal(url.searchParams.get(idField), order.orderId);
  }
});

test("idempotent replays, resumed payments and bank app returns use ordinary order URLs", () => {
  const replay = { ...order, created: false };
  assert.equal(checkoutOrderPath("en", replay, "Cash on Delivery"), "/en/account/orders/order-12");
  assert.equal(checkoutOrderPath("th", replay, "VNPAY"), "/th/checkout?paymentOrder=order-12");
  assert.equal(checkoutOrderPath("vi", { ...replay, resumed: true }, "VNPAY"), "/vi/checkout?paymentOrder=order-12&resumed=1");
  assert.equal(resolveBankAppReturn("vi:order-12").location, "/vi/checkout?paymentOrder=order-12");
});
