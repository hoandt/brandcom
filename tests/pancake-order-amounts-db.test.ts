import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const databaseUrl = process.env.CHECKOUT_TEST_DATABASE_URL;

test("rounds VND on retry and resync, and holds invalid orders before sending", { skip: !databaseUrl }, async t => {
  const shopId = 246803;
  const tenantId = `rounding-test-${randomUUID()}`;
  process.env.DATABASE_URL = databaseUrl;
  process.env.DEFAULT_TENANT_ID = tenantId;
  process.env.PANCAKE_SHOP_ID = String(shopId);
  process.env.PANCAKE_API_KEY = "test-key";
  const { prisma } = await import("../src/lib/prisma");
  const { queueBulkPancakeOrders } = await import("../src/lib/admin-pancake-orders");
  const { dispatchPancakeOrders } = await import("../src/lib/pancake-orders");
  const base = {
    customerName: "Test buyer", customerPhone: "0900000000", address: "Test address",
    orderStatus: "PROCESSING", paymentMethod: "Cash on Delivery", paymentStatus: "PENDING",
    shippingFee: 0, discount: 0,
  };
  const item = { sku: "FOAMDA_M3", variantId: "test-variant", productName: "Test item", price: "258999.61", quantity: 1 };
  const order = await prisma.order.create({ data: {
    ...base, orderNumber: tenantId, subtotal: item.price, totalAmount: item.price, items: { create: item },
    pancakeSync: { create: { shopId, status: "FAILED", operation: "CREATE", errorCode: "INVALID_ORDER" } },
  } });
  const ids = [order.id];
  const where = { orderId: order.id };
  t.after(async () => {
    await prisma.orderItem.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
    await prisma.storeSettings.deleteMany({ where: { tenantId } });
    await prisma.$disconnect();
  });
  const remote = { id: 321, custom_id: tenantId, shop_id: shopId, status: 0, shipping_fee: 0, total_discount: 0, cash: 0, cod: 259_000 };
  const request = t.mock.method(globalThis, "fetch", async () => Response.json(remote));

  assert.deepEqual(await queueBulkPancakeOrders([order.id]), [order.id]);
  await dispatchPancakeOrders([order.id]);
  const job = await prisma.pancakeOrderSync.findUniqueOrThrow({ where });
  assert.equal(job.status, "SYNCED", job.errorCode ?? undefined);
  assert.equal(job.pancakeOrderId, String(remote.id));
  const create = request.mock.calls[0].arguments[1]!;
  assert.equal(create.method, "POST");
  const payload = JSON.parse(String(create.body));
  assert.deepEqual(payload.items, [{ variation_id: "FOAMDA_M3", quantity: 1, variation_info: { retail_price: 259_000 } }]);
  assert.equal(payload.cod, 259_000);
  assert.equal(payload.cash, 0);
  const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
  assert.equal(saved.totalAmount.toString(), "258999.61");
  assert.equal(saved.items[0].price.toString(), "258999.61");

  await prisma.order.update({ where: { id: order.id }, data: {
    shippingFee: "1000.6", discount: "500.6", totalAmount: "259499.61", paymentStatus: "PAID",
    pancakeSync: { update: { status: "PENDING" } },
  } });
  Object.assign(remote, { shipping_fee: 1_001, total_discount: 501, cash: 259_500, cod: 0 });
  await dispatchPancakeOrders([order.id]);
  assert.equal((await prisma.pancakeOrderSync.findUniqueOrThrow({ where })).status, "SYNCED");
  const update = request.mock.calls[1].arguments[1]!;
  assert.equal(update.method, "PUT");
  assert.deepEqual(JSON.parse(String(update.body)), { shipping_fee: 1_001, discount: 501, cash: 259_500, cod: 0 });

  const previousRequests = request.mock.callCount();
  for (const [index, example] of [
    { items: { ...item, quantity: 2 }, total: "517999.22", error: "ITEM_TOTAL_MISMATCH" },
    { items: { ...item, price: "-0.1" }, total: "0", error: "INVALID_AMOUNT" },
    { items: { ...item, price: "9007199254740992" }, total: "0", error: "INVALID_AMOUNT" },
    { items: { ...item, sku: " " }, total: item.price, error: "INVALID_ITEMS" },
  ].entries()) {
    const invalid = await prisma.order.create({ data: {
      ...base, orderNumber: `${tenantId}-${index}`, subtotal: example.total, totalAmount: example.total,
      items: { create: example.items }, pancakeSync: { create: { shopId } },
    } });
    ids.push(invalid.id);
    await dispatchPancakeOrders([invalid.id]);
    const failed = await prisma.pancakeOrderSync.findUniqueOrThrow({ where: { orderId: invalid.id } });
    assert.equal(failed.status, "FAILED");
    assert.equal(failed.errorCode, example.error);
  }
  assert.equal(request.mock.callCount(), previousRequests);
});
