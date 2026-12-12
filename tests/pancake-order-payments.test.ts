import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "../src/generated/prisma/client";
import { pancakePaymentAmounts } from "../src/lib/pancake-orders";

test("paid COD records the saved total as cash and clears the amount to collect", () => {
  const order = { paymentMethod: "Cash on Delivery", paymentStatus: "PAID", vietQrReceipt: null };
  assert.deepEqual(pancakePaymentAmounts(order, 330_000), { cod: 0, cash: 330_000 });
  assert.deepEqual(pancakePaymentAmounts({ ...order, paymentMethod: "COD", paymentStatus: "PENDING" }, 330_000), {
    cod: 330_000,
    cash: 0,
  });
});

test("verified VietQR remains a bank transfer", () => {
  const order = {
    paymentMethod: "VNPAY",
    paymentStatus: "PAID",
    vietQrReceipt: { currency: "VND", amount: new Prisma.Decimal(159_000) },
  };
  assert.deepEqual(pancakePaymentAmounts(order, 159_000), { cod: 0, transfer_money: 159_000 });
});
