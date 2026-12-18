import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const databaseUrl = process.env.CHECKOUT_TEST_DATABASE_URL;

test("syncs VietQR receipts to a confirmed Pancake ID and holds ambiguous orders", { skip: !databaseUrl }, async (t) => {
  const shopId = 246801;
  const amount = 259_000;
  const discount = 10_000;
  const tenantId = `checkout-test-${randomUUID()}`;
  process.env.DATABASE_URL = databaseUrl;
  process.env.DEFAULT_TENANT_ID = tenantId;
  process.env.PANCAKE_SHOP_ID = String(shopId);
  process.env.PANCAKE_API_KEY = "test-pancake-key";
  const { prisma } = await import("../src/lib/prisma");
  const { dispatchPancakeOrders } = await import("../src/lib/pancake-orders");
  const { recordVerifiedVietQrPayment } = await import("../src/lib/vietqr-payment-confirmation");
  const orderIds: string[] = [];
  t.after(async () => {
    const where = { orderId: { in: orderIds } };
    await prisma.vietQrPaymentReceipt.deleteMany({ where });
    await prisma.orderItem.deleteMany({ where });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.storeSettings.deleteMany({ where: { tenantId } });
    await prisma.$disconnect();
  });

  type RemoteOrder = {
    id: number; custom_id: string; shop_id: number; status: number; cod: number;
    transfer_money: number; shipping_fee: number; total_discount: number;
  };
  const remote = new Map<number, RemoteOrder>();
  const creates: string[] = [];
  const updates: { id: number; cod: number; transfer_money: number; status?: number }[] = [];
  function addRemote(reference: string, status = 0, totalDiscount = discount) {
    const id = remote.size + 100;
    const order = { id, custom_id: reference, shop_id: shopId, status, cod: amount,
      transfer_money: 0, shipping_fee: 0, total_discount: totalDiscount };
    remote.set(id, order);
    return order;
  }
  t.mock.method(globalThis, "fetch", async (input: URL | string, init?: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://pos.pages.fm");
    const collection = `/api/v1/shops/${shopId}/orders`;
    if (url.pathname === collection && init?.method === "POST") {
      const payload = JSON.parse(String(init.body));
      creates.push(payload.custom_id);
      return Response.json(addRemote(payload.custom_id));
    }
    if (url.pathname === collection) {
      return Response.json({ data: [...remote.values()].filter((order) => order.custom_id === url.searchParams.get("search")), total_pages: 1 });
    }
    assert.ok(url.pathname.startsWith(`${collection}/`));
    const id = Number(url.pathname.slice(collection.length + 1));
    const order = remote.get(id);
    assert.ok(order);
    if (init?.method === "PUT") {
      const payload = JSON.parse(String(init.body));
      updates.push({ id, cod: payload.cod, transfer_money: payload.transfer_money, ...(payload.status !== undefined && { status: payload.status }) });
      remote.set(id, { ...order, ...payload, total_discount: payload.discount });
    }
    return Response.json(remote.get(id));
  });

  async function placeOrder(status: "PENDING" | "VERIFY", paid = false) {
    const orderNumber = `test-${randomUUID()}`;
    const order = await prisma.order.create({ data: {
      orderNumber, paymentMethod: "VNPAY", paymentStatus: paid ? "PAID" : "PENDING", orderStatus: "PROCESSING",
      customerName: "Demo Buyer", customerPhone: "0900000000", address: "Demo address",
      subtotal: amount + discount, shippingFee: 0, discount, totalAmount: amount,
      items: { create: { variantId: "variant-1", sku: "DEMO", productName: "Demo item", quantity: 1, price: amount + discount } },
      ...(paid && { vietQrReceipt: { create: { transactionId: orderNumber, amount, currency: "VND" } } }),
      pancakeSync: { create: { shopId, status, ...(status === "VERIFY" && { operation: "CREATE", errorCode: "CREATE_UNCERTAIN" }) } },
    } });
    orderIds.push(order.id);
    return order;
  }

  const pending = await placeOrder("PENDING");
  await dispatchPancakeOrders([pending.id]);
  const linked = await prisma.pancakeOrderSync.findUniqueOrThrow({ where: { orderId: pending.id } });
  assert.equal(linked.status, "FAILED");
  assert.equal(linked.errorCode, "PAYMENT_MISMATCH");
  assert.equal(linked.pancakeOrderId, "100");
  assert.equal(linked.lastSyncedAt, null);
  await prisma.$transaction((tx) => recordVerifiedVietQrPayment(tx, pending, {
    transactionId: pending.orderNumber, amount, currency: "VND",
  }));
  await dispatchPancakeOrders([pending.id]);
  assert.equal((await prisma.pancakeOrderSync.findUniqueOrThrow({ where: { orderId: pending.id } })).status, "SYNCED");

  const paid = await placeOrder("VERIFY", true);
  const found = addRemote(paid.orderNumber, 1, 0);
  await Promise.all([dispatchPancakeOrders([paid.id]), dispatchPancakeOrders([paid.id])]);
  const recovered = await prisma.pancakeOrderSync.findUniqueOrThrow({ where: { orderId: paid.id } });
  assert.equal(recovered.status, "SYNCED");
  assert.equal(recovered.pancakeOrderId, String(found.id));
  assert.equal(remote.get(found.id)?.status, 1);
  assert.equal(remote.get(found.id)?.total_discount, discount);

  const ambiguous = await placeOrder("VERIFY", true);
  addRemote(ambiguous.orderNumber);
  addRemote(ambiguous.orderNumber);
  await dispatchPancakeOrders([ambiguous.id]);
  const held = await prisma.pancakeOrderSync.findUniqueOrThrow({ where: { orderId: ambiguous.id } });
  assert.equal(held.status, "VERIFY");
  assert.equal(held.errorCode, "AMBIGUOUS_MATCH");
  assert.equal(held.pancakeOrderId, null);

  const closed = await placeOrder("VERIFY", true);
  addRemote(closed.orderNumber, 6);
  await dispatchPancakeOrders([closed.id]);
  const closedSync = await prisma.pancakeOrderSync.findUniqueOrThrow({ where: { orderId: closed.id } });
  assert.equal(closedSync.status, "VERIFY");
  assert.equal(closedSync.errorCode, "ORDER_CLOSED");

  const unpaid = await placeOrder("VERIFY");
  assert.equal((await dispatchPancakeOrders([unpaid.id])).processed, 0);
  assert.deepEqual(creates, [pending.orderNumber]);
  assert.deepEqual(updates, [
    { id: 100, cod: 0, transfer_money: amount },
    { id: found.id, cod: 0, transfer_money: amount },
  ]);
});
