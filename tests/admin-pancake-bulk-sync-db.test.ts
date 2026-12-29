import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const databaseUrl = process.env.CHECKOUT_TEST_DATABASE_URL;

test("queues and dispatches a full orders page and skips protected orders on retry", { skip: !databaseUrl }, async t => {
  const shopId = 246802;
  const tenantId = `bulk-test-${randomUUID()}`;
  process.env.DATABASE_URL = databaseUrl;
  process.env.DEFAULT_TENANT_ID = tenantId;
  process.env.PANCAKE_SHOP_ID = String(shopId);
  process.env.PANCAKE_API_KEY = "test-bulk-key";
  const { prisma } = await import("../src/lib/prisma");
  const { ADMIN_ORDERS_PAGE_SIZE, ADMIN_PANCAKE_FILTERS } = await import("../src/lib/order-management");
  const { getAdminPancakeStatuses, pancakeOrderFilter, queueBulkPancakeOrders } = await import("../src/lib/admin-pancake-orders");
  const { dispatchPancakeOrders } = await import("../src/lib/pancake-orders");
  const amount = 165_000;
  const orders = await prisma.order.createManyAndReturn({
    data: Array.from({ length: ADMIN_ORDERS_PAGE_SIZE }, (_, index) => ({
      orderNumber: `${tenantId}-${index}`, paymentMethod: "COD", paymentStatus: "PENDING", orderStatus: "SHIPPED",
      customerName: "Test buyer", customerPhone: "0900000000", address: "Test address",
      subtotal: amount, shippingFee: 0, totalAmount: amount,
    })),
    select: { id: true, orderStatus: true },
  });
  const ids = orders.map(order => order.id);
  const where = { orderId: { in: ids } };
  t.after(async () => {
    await prisma.orderItem.deleteMany({ where });
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
    await prisma.storeSettings.deleteMany({ where: { tenantId } });
    await prisma.$disconnect();
  });
  await prisma.orderItem.createMany({ data: ids.map(orderId => ({
    orderId, variantId: "bulk-variant", sku: "BULK", productName: "Test item", quantity: 1, price: amount,
  })) });
  const created = new Set<string>();
  t.mock.method(globalThis, "fetch", async (input: URL | string, init: RequestInit) => {
    assert.equal(new URL(input).pathname, `/api/v1/shops/${shopId}/orders`);
    assert.equal(init.method, "POST");
    const order = JSON.parse(String(init.body));
    assert.ok(!created.has(order.custom_id));
    created.add(order.custom_id);
    return Response.json({ id: created.size, custom_id: order.custom_id, shop_id: shopId, status: order.status, cod: amount });
  });

  assert.ok([...(await getAdminPancakeStatuses(orders)).statuses.values()].every(row => row.canSync && row.status === "NOT_SYNCED"));
  assert.deepEqual(new Set(await queueBulkPancakeOrders(ids)), new Set(ids));
  assert.deepEqual(await queueBulkPancakeOrders(ids), []);
  assert.deepEqual(await dispatchPancakeOrders(ids), { configured: true, processed: ADMIN_ORDERS_PAGE_SIZE, errors: 0 });
  assert.equal(created.size, ADMIN_ORDERS_PAGE_SIZE);
  assert.ok([...(await getAdminPancakeStatuses(orders)).statuses.values()].every(row => !row.canSync && row.status === "SYNCED"));
  assert.deepEqual(await queueBulkPancakeOrders(ids), []);

  const [failed, uncertain, cancelled, disconnected, deleted] = orders;
  const linked = await prisma.pancakeOrderSync.update({
    where: { orderId: failed.id }, data: { status: "FAILED", errorCode: "PAYMENT_MISMATCH" },
  });
  await prisma.order.updateMany({ where: { id: { in: [failed.id, cancelled.id] } }, data: { orderStatus: "CANCELLED" } });
  await prisma.order.update({ where: { id: deleted.id }, data: { orderStatus: "DELETED" } });
  await prisma.pancakeOrderSync.update({ where: { orderId: uncertain.id }, data: { status: "VERIFY", pancakeOrderId: null } });
  await prisma.pancakeOrderSync.update({ where: { orderId: disconnected.id }, data: { status: "FAILED", shopId: shopId + 1 } });
  await prisma.pancakeOrderSync.deleteMany({ where: { orderId: { in: [cancelled.id, deleted.id] } } });

  const current = await prisma.order.findMany({ where: { id: { in: ids } }, select: { id: true, orderStatus: true } });
  const { statuses } = await getAdminPancakeStatuses(current);
  assert.deepEqual(statuses.get(failed.id), { status: "LINKED_REVIEW", configured: true, canSync: true });
  assert.deepEqual(current.filter(order => statuses.get(order.id)?.canSync).map(order => order.id), [failed.id]);
  assert.deepEqual(await queueBulkPancakeOrders([failed.id, failed.id, uncertain.id, cancelled.id, disconnected.id, deleted.id, "missing"]), [failed.id]);
  const retried = await prisma.pancakeOrderSync.findUniqueOrThrow({ where: { orderId: failed.id } });
  assert.equal(retried.status, "PENDING");
  assert.equal(retried.errorCode, null);
  assert.equal(retried.pancakeOrderId, linked.pancakeOrderId);
  assert.equal(retried.revision, linked.revision + 1);

  const [review, skipped, unlinkedFailure] = orders.slice(5);
  await prisma.pancakeOrderSync.update({ where: { orderId: review.id }, data: { status: "FAILED", errorCode: "ORDER_TOTAL_MISMATCH" } });
  await prisma.pancakeOrderSync.update({ where: { orderId: skipped.id }, data: { status: "SKIPPED", pancakeOrderId: null } });
  await prisma.pancakeOrderSync.update({ where: { orderId: unlinkedFailure.id }, data: { status: "FAILED", pancakeOrderId: null, errorCode: "PAYMENT_MISMATCH" } });
  const visible = current.filter(order => order.orderStatus !== "DELETED");
  const scope = { id: { in: visible.map(order => order.id) } };
  const displayed = (await getAdminPancakeStatuses(visible)).statuses;
  for (const filter of ADMIN_PANCAKE_FILTERS) {
    const rows = await prisma.order.findMany({ where: { ...scope, ...pancakeOrderFilter(filter) }, select: { id: true } });
    const expected = visible.filter(order => filter === "ALL" || displayed.get(order.id)?.status === filter);
    assert.deepEqual(new Set(rows.map(row => row.id)), new Set(expected.map(row => row.id)), filter);
  }
  assert.equal((await getAdminPancakeStatuses([], prisma, { id: failed.id })).hasPendingSync, true);
  assert.equal((await getAdminPancakeStatuses([], prisma, { id: review.id })).hasPendingSync, false);
});
