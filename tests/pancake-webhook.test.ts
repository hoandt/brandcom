import assert from "node:assert/strict";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { test } from "node:test";
import { nextPancakeOrderStatus, parsePancakeWebhook } from "../src/lib/pancake-webhook";

test("recognizes POS order snapshots and limits fulfillment transitions", () => {
  const order = { shop_id: 11, id: "901", status: 2, updated_at: "2026-12-30T09:12:11" };
  const parse = (value: unknown) => parsePancakeWebhook(Buffer.from(JSON.stringify(value)), 11);
  assert.equal(parse(order).order?.updated_at, "2026-12-30T09:12:11.000Z");
  assert.equal(parse({ type: "orders", data: { record: order } }).order?.id, "901");
  assert.equal(parse({ type: "orders", data: { ...order, shop_id: 12 } }).shopMismatch, true);
  for (const other of [{ ...order, type: "einvoices" }, { data: { record: order } }, { ...order, test: true }]) {
    assert.equal(parse(other).order, null);
  }
  for (const status of [0, 1, 4, 5, 7, 8, 9, 15, 17, 99]) {
    assert.equal(nextPancakeOrderStatus("PROCESSING", { ...order, status }), null);
  }
  assert.equal(nextPancakeOrderStatus("PROCESSING", { ...order, status: 16 }), "DELIVERED");
  assert.equal(nextPancakeOrderStatus("SHIPPED", { ...order, status: 6 }), null);
  assert.equal(nextPancakeOrderStatus("PROCESSING", { ...order, is_removed: true }), null);
  for (const current of ["CANCELLED", "DELIVERED", "COMPLETED", "DELETED"]) {
    assert.equal(nextPancakeOrderStatus(current, order), null);
  }
});

test("waiting for pickup ships an open order only with a carrier tracking code", () => {
  function snapshot(status: number, partner: unknown, extra = {}) {
    const raw = Buffer.from(JSON.stringify({ shop_id: 11, id: 901, status, partner, ...extra }));
    return parsePancakeWebhook(raw, 11).order!;
  }
  const tracked = snapshot(9, { extend_code: "  TRACK-123  " });
  assert.equal(tracked.partner?.extend_code, "TRACK-123");
  for (const current of ["PENDING", "PROCESSING"]) {
    assert.equal(nextPancakeOrderStatus(current, tracked), "SHIPPED");
  }
  for (const partner of [undefined, null, {}, { extend_code: "   " }, { partner_status: "request_received" }]) {
    assert.equal(nextPancakeOrderStatus("PROCESSING", snapshot(9, partner, { tracking_link: "https://example.com" })), null);
  }
  assert.equal(nextPancakeOrderStatus("PROCESSING", snapshot(9, { extend_code: null, order_number_vtp: "VTP123" })), "SHIPPED");
  assert.equal(nextPancakeOrderStatus("PROCESSING", snapshot(0, tracked.partner)), null);
  assert.equal(nextPancakeOrderStatus("PROCESSING", snapshot(9, tracked.partner, { is_removed: true })), null);
  for (const current of ["SHIPPED", "DELIVERED", "COMPLETED", "CANCELLED", "DELETED"]) {
    assert.equal(nextPancakeOrderStatus(current, tracked), null);
  }
});

const databaseUrl = process.env.CHECKOUT_TEST_DATABASE_URL;

test("relays original bytes, retries each destination and advances linked orders exactly once", { skip: !databaseUrl }, async t => {
  const shopId = randomInt(10_000_000, 20_000_000);
  const key = randomUUID();
  process.env.DATABASE_URL = databaseUrl;
  process.env.ORDER_WEBHOOK_URL = "https://orders.example.com/webhook";
  process.env.ORDER_WEBHOOK_SECRET = "test-publisher";
  process.env.PANCAKE_WEBHOOK_SHOPS = JSON.stringify({ [shopId]: { secret: key, swiftHubHeaders: { "X-API-Key": "swift-test" } } });
  const { prisma } = await import("../src/lib/prisma");
  const { POST } = await import("../src/app/api/webhooks/pancake/route");
  const { dispatchPancakeWebhookDeliveries: dispatch } = await import("../src/lib/pancake-webhook-deliveries");

  const orderIds: string[] = [];
  const suffix = randomUUID();
  const warehouse = await prisma.warehouse.create({ data: {
    name: suffix, code: suffix, contactName: "Test", phone: "000", address: "Demo",
    provinceId: "P", provinceName: "P", districtId: "D", districtName: "D", wardId: "W", wardName: "W",
  } });
  const variant = await prisma.productVariant.create({ data: {
    product: { create: { slug: suffix, name: "Test product" } }, sku: suffix, name: "Test variant", price: 100, stock: 8,
    inventories: { create: { warehouseId: warehouse.id, quantity: 8 } },
  } });
  t.after(async () => {
    await prisma.pancakeWebhookDelivery.deleteMany({ where: { shopId } });
    await prisma.orderWebhookOutbox.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.productVariant.delete({ where: { id: variant.id } });
    await prisma.product.delete({ where: { id: variant.productId } });
    await prisma.warehouse.delete({ where: { id: warehouse.id } });
    await prisma.$disconnect();
  });
  async function placeOrder(remoteId: string | null, shop = shopId) {
    const order = await prisma.order.create({ data: {
      orderNumber: randomUUID(), customerName: "Demo", customerPhone: "000", address: "Demo",
      subtotal: 200, shippingFee: 0, totalAmount: 200, paymentMethod: "COD", paymentStatus: "PENDING", orderStatus: "PROCESSING",
      items: { create: { variantId: variant.id, sku: variant.sku, productName: "Test", price: 100, quantity: 2,
        allocations: { create: { warehouseId: warehouse.id, quantity: 2 } } } },
      pancakeSync: { create: { shopId: shop, pancakeOrderId: remoteId, status: remoteId ? "SYNCED" : "PENDING", lastOrderStatus: "PROCESSING" } },
    } });
    orderIds.push(order.id);
    return order;
  }
  function receive(raw: string, secret: string = key) {
    return POST(new Request("https://auria.example/api/webhooks/pancake", {
      method: "POST", body: raw, headers: { "X-Pancake-Webhook-Secret": secret, Authorization: "private-incoming" },
    }));
  }
  const eventId = (raw: string) => createHash("sha256").update(shopId + ":" + raw).digest("hex");
  const readOrder = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
  const countChanges = (orderId: string) => prisma.orderWebhookOutbox.count({ where: { orderId, eventType: "order.status_changed" } });
  let swiftStatus = 503;
  const forwarded: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    assert.equal(String(input), "https://api.swifthub.net/api/webhook/v1/Pancake/receive");
    assert.equal(init.redirect, "manual");
    assert.equal(init.method, "POST");
    const raw = Buffer.from(init.body as Uint8Array).toString();
    const headers = new Headers(init.headers);
    assert.equal(headers.get("Idempotency-Key"), eventId(raw));
    assert.equal(headers.get("X-API-Key"), "swift-test");
    assert.equal(headers.get("X-Pancake-Webhook-Secret"), null);
    assert.equal(headers.get("Authorization"), null);
    forwarded.push(raw);
    return new Response(null, { status: swiftStatus });
  });
  const shipped = await placeOrder("31");
  const otherShop = await placeOrder("31", shopId + 1);
  function snapshot(id: number, status: number, day: number, extra = {}) {
    return JSON.stringify({ shop_id: shopId, id, status, updated_at: `2026-12-${day}T10:00:00Z`, note: "Đơn thử", ...extra }, null, 2) + "\n";
  }
  async function deliver(raw: string) {
    assert.equal((await receive(raw)).status, 200);
    return dispatch(eventId(raw));
  }
  const raw = snapshot(31, 2, 21, { custom_id: shipped.orderNumber });
  assert.equal((await receive(raw, "wrong-shop-secret")).status, 401);
  assert.equal((await receive(snapshot(31, 6, 22, { shop_id: shopId + 1 }))).status, 403);
  assert.equal((await receive("invalid JSON")).status, 400);
  assert.equal(await prisma.pancakeWebhookDelivery.count({ where: { shopId } }), 0);
  const responses = await Promise.all([receive(raw), receive(raw)]);
  assert.ok(responses.every(response => response.status === 200));
  await Promise.all([dispatch(eventId(raw)), dispatch(eventId(raw))]);
  assert.deepEqual(forwarded, [raw]);
  assert.equal((await readOrder(shipped.id)).orderStatus, "SHIPPED");
  assert.equal((await readOrder(otherShop.id)).orderStatus, "PROCESSING");
  assert.equal(await countChanges(shipped.id), 1);
  swiftStatus = 204;
  await prisma.pancakeWebhookDelivery.updateMany({ where: { eventId: eventId(raw), target: "SWIFTHUB" }, data: { nextAttemptAt: new Date(0) } });
  assert.equal((await dispatch(eventId(raw))).completed, 1);
  assert.deepEqual(forwarded, [raw, raw]);
  assert.equal(await prisma.pancakeWebhookDelivery.count({ where: { eventId: eventId(raw), body: { not: null } } }), 0);
  await deliver(snapshot(31, 3, 20)); // Stale delivery confirmation.
  await deliver(snapshot(31, 6, 22)); // Cancellation after shipment.
  const invoice = snapshot(31, 3, 23, { type: "einvoices" });
  await deliver(invoice);
  assert.ok(forwarded.includes(invoice));
  assert.equal(await prisma.pancakeWebhookDelivery.count({ where: { eventId: eventId(invoice), target: "ORDER_STATUS" } }), 0);
  await deliver(snapshot(31, 3, 23, { custom_id: "different-order" }));
  assert.equal((await readOrder(shipped.id)).orderStatus, "SHIPPED");
  await deliver(snapshot(31, 16, 24));
  await deliver(snapshot(31, 2, 25));
  assert.equal((await readOrder(shipped.id)).orderStatus, "DELIVERED");
  assert.equal((await readOrder(shipped.id)).paymentStatus, "PENDING");
  assert.equal(await countChanges(shipped.id), 2);
  const link = await prisma.pancakeOrderSync.findUniqueOrThrow({ where: { orderId: shipped.id } });
  assert.equal(link.status, "SYNCED");
  assert.equal(link.lastOrderStatus, "DELIVERED");

  const pickup = await placeOrder("32");
  const waiting = snapshot(32, 9, 22);
  const waybill = { partner: { extend_code: " TRACK-32 " } };
  const tracked = snapshot(32, 9, 22, waybill);
  await deliver(waiting);
  await deliver(snapshot(32, 9, 21, waybill));
  assert.equal((await readOrder(pickup.id)).orderStatus, "PROCESSING");
  await deliver(tracked); // The waybill arrived at the same POS timestamp.
  const picked = await readOrder(pickup.id);
  assert.equal(picked.orderStatus, "SHIPPED");
  assert.equal(picked.trackingCode, "TRACK-32");
  const pickupSync = await prisma.pancakeOrderSync.findUniqueOrThrow({ where: { orderId: pickup.id } });
  assert.equal(pickupSync.status, "SYNCED");
  assert.equal(pickupSync.lastOrderStatus, "SHIPPED");
  assert.equal(pickupSync.lastWebhookStatus, 9);
  // An older copy without a waybill cannot erase the evidence or reapply a manual edit.
  await prisma.order.update({ where: { id: pickup.id }, data: { orderStatus: "PROCESSING" } });
  await deliver(JSON.stringify(JSON.parse(waiting)));
  await deliver(JSON.stringify(JSON.parse(tracked)));
  assert.equal((await readOrder(pickup.id)).orderStatus, "PROCESSING");
  assert.equal(await countChanges(pickup.id), 1);

  const direct = await placeOrder("33");
  await prisma.order.update({ where: { id: direct.id }, data: { trackingCode: "EXISTING-33" } });
  await deliver(snapshot(33, 0, 21));
  await deliver(snapshot(33, 9, 22, { partner: { extend_code: "POS-33" } }));
  assert.equal((await readOrder(direct.id)).orderStatus, "SHIPPED");
  await deliver(snapshot(33, 2, 23));
  assert.equal((await readOrder(direct.id)).trackingCode, "EXISTING-33");
  assert.equal(await countChanges(direct.id), 1);

  const cancelled = await placeOrder(null);
  const cancel = snapshot(40, 6, 23, { custom_id: cancelled.orderNumber, system_id: "4000" });
  assert.equal((await deliver(cancel)).retried, 1);
  assert.equal((await readOrder(cancelled.id)).orderStatus, "PROCESSING");
  await prisma.pancakeOrderSync.update({ where: { orderId: cancelled.id }, data: { pancakeOrderId: "4000" } });
  await prisma.pancakeWebhookDelivery.updateMany({ where: { eventId: eventId(cancel), target: "ORDER_STATUS" }, data: { nextAttemptAt: new Date(0) } });
  assert.equal((await dispatch(eventId(cancel))).completed, 1);
  await deliver(cancel);
  await deliver(snapshot(40, 6, 24, { system_id: "4000" }));
  await deliver(snapshot(40, 3, 25, { system_id: "4000" }));
  assert.equal(forwarded.filter(body => body === cancel).length, 1);
  assert.equal((await readOrder(cancelled.id)).orderStatus, "CANCELLED");
  assert.equal(await countChanges(cancelled.id), 1);
  assert.equal((await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } })).stock, 10);
  assert.equal((await prisma.warehouseInventory.findFirstOrThrow({ where: { warehouseId: warehouse.id, variantId: variant.id } })).quantity, 10);

  const edited = await placeOrder("52");
  const initial = snapshot(52, 2, 21);
  await deliver(initial);
  await prisma.order.update({ where: { id: edited.id }, data: { orderStatus: "PROCESSING" } });
  // A re-encoded copy of the same POS version must respect a later local edit.
  await deliver(JSON.stringify(JSON.parse(initial)));
  assert.equal((await readOrder(edited.id)).orderStatus, "PROCESSING");
  await deliver(snapshot(52, 3, 21)); // Distinct fulfillment milestone even at equal timestamp precision.
  assert.equal((await readOrder(edited.id)).orderStatus, "DELIVERED");
});
