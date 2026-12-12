import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveBankAppReturn } from "../src/lib/vietqr-checkout-navigation";

test("the bank return records checkout and fallback destinations without keeping malformed context", () => {
  assert.deepEqual(resolveBankAppReturn("th:order_123"), {
    location: "/th/checkout?paymentOrder=order_123",
    destination: "/th/checkout",
    outcome: "CHECKOUT",
    orderId: "order_123",
  });
  assert.deepEqual(resolveBankAppReturn(undefined), {
    location: "/vi/account/orders",
    destination: "/vi/account/orders",
    outcome: "MISSING_CONTEXT",
    orderId: null,
  });
  assert.deepEqual(resolveBankAppReturn("vi:https://example.test"), {
    location: "/vi/account/orders",
    destination: "/vi/account/orders",
    outcome: "INVALID_CONTEXT",
    orderId: null,
  });
});
