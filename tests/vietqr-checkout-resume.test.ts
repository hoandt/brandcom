import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { getCheckoutVietQrReference } from "../src/lib/checkout-vietqr-reference";
import { resumePendingVietQrCheckout } from "../src/lib/vietqr-checkout-resume";

const databaseUrl = process.env.CHECKOUT_TEST_DATABASE_URL;

test("concurrent VietQR attempts share one pending order and keep their association after payment", { skip: !databaseUrl }, async (t) => {
  process.env.DATABASE_URL = databaseUrl;
  const { prisma } = await import("../src/lib/prisma");
  const buyer = await prisma.user.create({ data: {}, select: { id: true } });
  t.after(async () => {
    await prisma.orderItem.deleteMany({ where: { order: { userId: buyer.id } } });
    await prisma.order.deleteMany({ where: { userId: buyer.id } });
    await prisma.user.delete({ where: { id: buyer.id } });
    await prisma.$disconnect();
  });

  const item = { variantId: "variant-1", sku: "DEMO", productName: "Demo item", quantity: 1, price: 269_000 };
  function placeOrder(variantId = item.variantId) {
    const orderNumber = getCheckoutVietQrReference(randomUUID());
    const items = [{ ...item, variantId }];
    const checkout = {
      orderNumber, userId: buyer.id, customerName: "Demo Buyer", customerPhone: "0900000000", address: "Demo address",
      paymentMethod: "VNPAY", paymentStatus: "PENDING", orderStatus: "PROCESSING", shippingCarrier: "spx",
      subtotal: 269_000, shippingFee: 0, shippingDiscount: 20_000, discount: 10_000, totalAmount: 259_000,
      shippingParams: { carrier: "spx", location: { ward: "Demo ward" } },
      vietQrPayment: { bankBin: "970416", accountNumber: "00123456789", accountName: "DEMO SHOP", transferContent: orderNumber },
    };
    return prisma.$transaction(async (tx) => {
      const existing = await resumePendingVietQrCheckout(tx, checkout, items);
      const order = existing ?? await tx.order.create({
        data: { ...checkout, items: { create: items } },
        select: { id: true, orderNumber: true },
      });
      return { order, reference: orderNumber };
    });
  }

  const [first, second] = await Promise.all([placeOrder(), placeOrder()]);
  assert.deepEqual(first.order, second.order);
  assert.equal(await prisma.order.count({ where: { userId: buyer.id } }), 1);
  assert.equal(await prisma.orderItem.count({ where: { orderId: first.order.id } }), 1);

  const resumed = first.reference === first.order.orderNumber ? second : first;
  await prisma.order.update({ where: { id: first.order.id }, data: { paymentStatus: "PAID" } });
  const attempt = await prisma.vietQrCheckoutAttempt.findUniqueOrThrow({ where: { reference: resumed.reference } });
  assert.equal(attempt.orderId, first.order.id);

  const nextPurchase = await placeOrder();
  assert.notEqual(nextPurchase.order.id, first.order.id);
  assert.notEqual((await placeOrder("variant-2")).order.id, nextPurchase.order.id);

  await prisma.order.update({ where: { id: nextPurchase.order.id }, data: { createdAt: new Date(Date.now() - 29 * 60_000) } });
  assert.deepEqual((await placeOrder()).order, nextPurchase.order);
  await prisma.order.update({ where: { id: nextPurchase.order.id }, data: { createdAt: new Date(Date.now() - 31 * 60_000) } });
  assert.notEqual((await placeOrder()).order.id, nextPurchase.order.id);
});
