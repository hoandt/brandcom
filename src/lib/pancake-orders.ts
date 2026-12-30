import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { Prisma, type PancakeOrderSync, type PancakeSyncOperation, type PancakeSyncStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { getPancakeConnections } from "@/lib/pancake-settings.server";
import { getStoreSettings } from "@/lib/store-settings";
import { fetchPancake, pancakeOrderIdPattern, PancakeError, type PancakeConfig, type PancakeErrorCode } from "@/lib/pancake-api";

const statusCodes: Record<string, number | undefined> = {
  PENDING: 0, PROCESSING: 0, SHIPPED: 2, DELIVERED: 3, CANCELLED: 6, DELETED: 6,
};
const uncertainCreateCodes: PancakeErrorCode[] = ["UNAVAILABLE", "RESPONSE_MISMATCH", "ORDER_TOTAL_MISMATCH", "PAYMENT_MISMATCH"];
const paidVietQrOrder = {
  paymentStatus: "PAID",
  orderStatus: { notIn: ["CANCELLED", DELETED_ORDER_STATUS] },
  vietQrReceipt: { is: { currency: "VND" } },
} satisfies Prisma.OrderWhereInput;
const unverifiedCreate = { status: "VERIFY", errorCode: "CREATE_UNCERTAIN", pancakeOrderId: null } as const;
const dispatchBatchSize = 5;

type PancakeOrderQuickActions = {
  warehouses: { id: string; name: string }[];
  fallback: boolean;
  products: { sku: string; mapped: boolean }[];
  retiredSkus: string[];
};

export function pancakeSummary(job: PancakeOrderSync | null, config: PancakeConfig | null, quickActions?: PancakeOrderQuickActions) {
  return {
    configured: Boolean(config),
    shopUnavailable: Boolean(job && !config),
    linkedOrderId: job?.pancakeOrderId ?? null,
    shopId: job?.shopId ?? null,
    status: job?.status ?? ("NOT_SYNCED" as const),
    operation: job?.operation ?? null,
    lastAttemptAt: job?.lastAttemptAt?.toISOString() ?? null,
    lastSyncedAt: job?.lastSyncedAt?.toISOString() ?? null,
    errorCode: job?.errorCode ?? null,
    quickActions,
  };
}

export type PancakeSummary = ReturnType<typeof pancakeSummary>;

export async function getPancakeOrderQuickActions(orderId: string, job: PancakeOrderSync | null, config: PancakeConfig | null) {
  if (!config || job?.status !== "FAILED" || job.operation !== "CREATE" ||
    !["WAREHOUSE_UNMAPPED", "WAREHOUSE_SPLIT", "REQUEST_REJECTED", "INVALID_ORDER"].includes(job.errorCode ?? "")) return;

  const items = await prisma.orderItem.findMany({
    where: { orderId },
    select: {
      sku: true, variantId: true,
      allocations: { select: { warehouse: { select: { id: true, name: true } } } },
    },
  });
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: items.map(item => item.variantId) } },
    select: { id: true, sku: true, pancakeMappings: { where: { shopId: config.shopId }, select: { auriaVariantId: true } } },
  });
  const byVariant = new Map(variants.map(variant => [variant.id, variant]));
  const configuredWarehouses = new Set(config.warehouseRouting?.links.map(link => link.auriaWarehouseId));
  const warehouses = new Map<string, string>();
  const products = new Map<string, boolean>();
  const retiredSkus = new Set<string>();
  let fallback = false;
  const split = job.errorCode === "WAREHOUSE_SPLIT";
  const reviewWarehouse = split || job.errorCode === "WAREHOUSE_UNMAPPED";
  for (const item of items) {
    if (reviewWarehouse) {
      for (const { warehouse } of item.allocations) {
        if (split || !configuredWarehouses.has(warehouse.id)) warehouses.set(warehouse.id, warehouse.name);
      }
      if (!item.allocations.length && (split || !config.warehouseRouting?.fallbackWarehouseId)) fallback = true;
    }
    const variant = byVariant.get(item.variantId);
    if (variant) {
      const mapped = variant.pancakeMappings.length > 0;
      if (!mapped || job.errorCode === "REQUEST_REJECTED") products.set(variant.sku, mapped);
    }
    if (!variant) retiredSkus.add(item.sku);
  }
  return {
    warehouses: [...warehouses].map(([id, name]) => ({ id, name })),
    fallback,
    products: [...products].map(([sku, mapped]) => ({ sku, mapped })),
    retiredSkus: [...retiredSkus],
  };
}

export async function queuePancakeOrders(
  tx: Prisma.TransactionClient, ids: string[], create = false,
) {
  if (!ids.length) return;
  const { configs, defaultShopId, shopIds } = await getPancakeConnections(tx);
  if (!shopIds.length) return;
  if (create) {
    if (!defaultShopId || !configs.has(defaultShopId)) return;
    await tx.pancakeOrderSync.createMany({
      data: ids.map(orderId => ({ orderId, shopId: defaultShopId })),
      skipDuplicates: true,
    });
    return;
  }
  await tx.pancakeOrderSync.updateMany({
    where: { orderId: { in: ids }, shopId: { in: shopIds }, status: { not: "VERIFY" } },
    // Leave a running lease in place. The worker will see the revision change.
    data: { status: "PENDING", revision: { increment: 1 }, errorCode: null },
  });
}

type PancakeOrder = {
  id: number | string;
  system_id?: number | string;
  shop_id?: number | string;
  custom_id?: string | null;
  note?: string | null;
  status?: number;
  cod?: number;
  cash?: number;
  transfer_money?: number;
  warehouse_id?: string | null;
  shipping_fee?: number;
  total_discount?: number;
};

function pancakeOrder(value: unknown): PancakeOrder | null {
  const order = value && typeof value === "object" && "data" in value ? value.data : value;
  if (!order || typeof order !== "object" || !("id" in order)) return null;
  const { id } = order;
  return (typeof id === "string" || typeof id === "number" && Number.isSafeInteger(id)) && pancakeOrderIdPattern.test(String(id))
    ? order as PancakeOrder : null;
}

function matchesPancakeId(order: PancakeOrder, id: string) {
  return String(order.id) === id || (order.system_id != null && String(order.system_id) === id);
}

function belongsToPancakeShop(order: PancakeOrder, shopId: number) {
  return order.shop_id == null || String(order.shop_id) === String(shopId);
}

function matchesAuriaReference(order: PancakeOrder, orderNumber: string) {
  if (order.custom_id) return order.custom_id === orderNumber;
  return String(order.id) === orderNumber || (typeof order.note === "string" && order.note.trim() === `Auria ${orderNumber}`);
}

function isClosedPancakeOrder(order: PancakeOrder) {
  return order.status === 6 || order.status === 7;
}

async function getUnclaimedPancakeOrderId(job: PancakeOrderSync, order: PancakeOrder) {
  const id = String(order.id);
  const ids = order.system_id == null ? [id] : [id, String(order.system_id)];
  const existing = await prisma.pancakeOrderSync.findFirst({
    where: { shopId: job.shopId, pancakeOrderId: { in: ids }, orderId: { not: job.orderId } },
    select: { orderId: true },
  });
  if (existing) throw new PancakeError("ORDER_ALREADY_LINKED");
  return id;
}

function wholeVnd(amount: Prisma.Decimal) {
  if (!amount.isFinite() || amount.lt(0) || amount.gt(Number.MAX_SAFE_INTEGER)) {
    throw new PancakeError("INVALID_AMOUNT");
  }
  return amount.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toNumber();
}

function hasOrderAmountMismatch(remote: PancakeOrder, order: Pick<Order, "shippingFee" | "discount">) {
  return (remote.shipping_fee != null && remote.shipping_fee !== wholeVnd(order.shippingFee)) ||
    (remote.total_discount != null && remote.total_discount !== wholeVnd(order.discount));
}

const orderSelect = {
  orderNumber: true, orderStatus: true, customerName: true, customerPhone: true, customerEmail: true,
  address: true, ward: true, district: true, province: true, paymentMethod: true, paymentStatus: true,
  shippingFee: true, discount: true, totalAmount: true,
  vietQrReceipt: { select: { amount: true, currency: true } },
  items: { select: {
    variantId: true, sku: true, price: true, quantity: true,
    allocations: { select: { warehouseId: true } },
  } },
} satisfies Prisma.OrderSelect;
type Order = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

export function pancakePaymentAmounts(
  order: Pick<Order, "paymentMethod" | "paymentStatus" | "vietQrReceipt">,
  totalAmount: number,
) {
  const isCod = ["cod", "cash on delivery"].includes(order.paymentMethod.trim().toLowerCase());
  const isPaid = order.paymentStatus === "PAID";
  const isPending = order.paymentStatus === "PENDING";
  if (isCod && (isPaid || isPending)) {
    // Pancake calculates the remaining COD from the cash it records as received.
    return { cod: isPaid ? 0 : totalAmount, cash: isPaid ? totalAmount : 0 };
  }
  if (isPaid && order.vietQrReceipt?.currency === "VND") {
    return { cod: 0, transfer_money: wholeVnd(order.vietQrReceipt.amount) };
  }
  return { cod: 0 };
}

function resolvePancakeWarehouse(items: Order["items"], routing: PancakeConfig["warehouseRouting"]) {
  if (!routing || (!routing.links.length && !routing.fallbackWarehouseId)) return undefined;
  const byWarehouse = new Map(routing.links.map(({ auriaWarehouseId, pancakeWarehouseId }) => [auriaWarehouseId, pancakeWarehouseId]));
  const targets = new Set<string>();
  for (const item of items) {
    const ids = item.allocations.length
      ? item.allocations.map(({ warehouseId }) => byWarehouse.get(warehouseId))
      : [routing.fallbackWarehouseId];
    for (const id of ids) {
      if (!id) throw new PancakeError("WAREHOUSE_UNMAPPED");
      targets.add(id);
    }
  }
  if (targets.size > 1) throw new PancakeError("WAREHOUSE_SPLIT");
  return targets.values().next().value;
}

async function syncPayload(order: Order, operation: PancakeSyncOperation, config: PancakeConfig, lastOrderStatus: string | null) {
  if (operation === "CANCEL") return { status: 6 };
  const status = statusCodes[order.orderStatus];
  if (status === undefined) throw new PancakeError("UNSUPPORTED_STATUS");
  const settings = await getStoreSettings();
  if (settings.currency !== "VND") throw new PancakeError("UNSUPPORTED_CURRENCY");
  const totalAmount = wholeVnd(order.totalAmount);
  // Pancake accepts the order-level discount and returns the calculated total_discount.
  const amounts = { shipping_fee: wholeVnd(order.shippingFee), discount: wholeVnd(order.discount) };
  const payment = pancakePaymentAmounts(order, totalAmount);
  if (operation === "UPDATE") return { ...payment, ...amounts, ...(lastOrderStatus !== order.orderStatus && { status }) };

  if (!order.items.length || order.items.some(item => !item.sku.trim() || item.quantity < 1)) {
    throw new PancakeError("INVALID_ITEMS");
  }
  const warehouseId = resolvePancakeWarehouse(order.items, config.warehouseRouting);
  const mappings = await prisma.pancakeVariantMapping.findMany({
    where: { shopId: config.shopId, auriaVariantId: { in: order.items.map(item => item.variantId) } },
    select: { auriaVariantId: true, pancakeProductId: true, pancakeVariationId: true },
  });
  const byVariant = new Map(mappings.map(mapping => [mapping.auriaVariantId, mapping]));
  const items = order.items.map(item => {
    const mapping = byVariant.get(item.variantId);
    return {
      ...(mapping && { product_id: mapping.pancakeProductId }),
      variation_id: mapping?.pancakeVariationId ?? item.sku,
      quantity: item.quantity, variation_info: { retail_price: wholeVnd(item.price) },
    };
  });
  // POS derives the payable total from the whole-dong unit price of each item.
  const gross = items.reduce(
    (sum, item) => sum + BigInt(item.quantity) * BigInt(item.variation_info.retail_price),
    BigInt(amounts.shipping_fee),
  );
  if (gross - BigInt(amounts.discount) !== BigInt(totalAmount)) {
    throw new PancakeError("ITEM_TOTAL_MISMATCH");
  }
  const fullAddress = [order.address, order.ward, order.district, order.province].filter(Boolean).join(", ");
  return {
    ...payment, ...amounts, status,
    shop_id: config.shopId, custom_id: order.orderNumber, note: `Auria ${order.orderNumber}`,
    ...(warehouseId && { warehouse_id: warehouseId }),
    order_currency: "VND", merge_order: false, is_abandoned_order: false,
    bill_full_name: order.customerName, bill_phone_number: order.customerPhone,
    ...(order.customerEmail && { bill_email: order.customerEmail }),
    shipping_address: {
      full_name: order.customerName, phone_number: order.customerPhone, address: fullAddress, full_address: fullAddress,
    },
    items,
  };
}

function completePatch(status: PancakeSyncStatus, errorCode: PancakeErrorCode | null) {
  return { status, errorCode, leaseToken: null, leaseUntil: null };
}

async function completeSync(
  job: PancakeOrderSync, token: string, status: PancakeSyncStatus, errorCode: PancakeErrorCode | null,
  linked?: { id: string; orderStatus?: string },
) {
  const where = { orderId: job.orderId, leaseToken: token };
  const link = linked ? {
    pancakeOrderId: linked.id,
    ...(linked.orderStatus && { lastOrderStatus: linked.orderStatus }),
    ...(status === "SYNCED" && { lastSyncedAt: new Date() }),
  } : {};
  if (status === "VERIFY") {
    await prisma.pancakeOrderSync.updateMany({ where, data: completePatch(status, errorCode) });
    return;
  }
  const result = await prisma.pancakeOrderSync.updateMany({
    where: { ...where, revision: job.revision },
    data: { ...completePatch(status, errorCode), ...link },
  });
  if (!result.count) {
    await prisma.pancakeOrderSync.updateMany({
      where, data: { ...completePatch("PENDING", null), ...link },
    });
  }
}

async function syncOrder(job: PancakeOrderSync, config: PancakeConfig) {
  const order = await prisma.order.findUnique({ where: { id: job.orderId }, select: orderSelect });
  const now = new Date();
  const where = {
    orderId: job.orderId, shopId: config.shopId, status: "PENDING" as const, revision: job.revision,
    OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
  };
  if (job.leaseUntil && job.operation === "CREATE" && !job.pancakeOrderId) {
    await prisma.pancakeOrderSync.updateMany({ where, data: completePatch("VERIFY", "CREATE_UNCERTAIN") });
    return;
  }
  const cancelled = order?.orderStatus === "CANCELLED" || order?.orderStatus === DELETED_ORDER_STATUS;
  if (!order || cancelled && !job.pancakeOrderId) {
    await prisma.pancakeOrderSync.updateMany({
      where, data: completePatch(order ? "SKIPPED" : "FAILED", order ? null : "ORDER_MISSING"),
    });
    return;
  }
  const operation = job.pancakeOrderId ? (cancelled ? "CANCEL" : "UPDATE") : "CREATE";
  const token = randomUUID();
  const claim = await prisma.pancakeOrderSync.updateMany({
    where, data: { operation, leaseToken: token, leaseUntil: new Date(now.getTime() + 60_000), lastAttemptAt: now },
  });
  if (!claim.count) return;

  let payload;
  try {
    payload = await syncPayload(order, operation, config, job.lastOrderStatus);
  } catch (error) {
    await completeSync(job, token, "FAILED", error instanceof PancakeError ? error.code : "UNAVAILABLE");
    return;
  }
  let confirmedId: string;
  let createdOrder: PancakeOrder | undefined;
  try {
    const remotePath = job.pancakeOrderId ? `/orders/${encodeURIComponent(job.pancakeOrderId)}` : "/orders";
    const acknowledgement = await fetchPancake(config, remotePath, {
      method: job.pancakeOrderId ? "PUT" : "POST", data: payload,
    });
    const remote = pancakeOrder(operation === "UPDATE" ? await fetchPancake(config, remotePath) : acknowledgement);
    if (!remote || !belongsToPancakeShop(remote, config.shopId) ||
      (job.pancakeOrderId && !matchesPancakeId(remote, job.pancakeOrderId)) ||
      (remote.custom_id && remote.custom_id !== order.orderNumber)) throw new PancakeError("RESPONSE_MISMATCH");
    if (operation === "CREATE" && matchesAuriaReference(remote, order.orderNumber)) {
      if (isClosedPancakeOrder(remote)) throw new PancakeError("ORDER_CLOSED");
      createdOrder = remote;
    }
    if (operation !== "CANCEL" && hasOrderAmountMismatch(remote, order)) throw new PancakeError("ORDER_TOTAL_MISMATCH");
    if (operation === "UPDATE" && (remote.shipping_fee == null || remote.total_discount == null || remote.cod == null)) {
      throw new PancakeError("RESPONSE_MISMATCH");
    }
    for (const field of ["cod", "cash", "transfer_money"] as const) {
      if ("cod" in payload && payload[field] !== undefined &&
        (operation === "UPDATE" || remote[field] !== undefined) && remote[field] !== payload[field]) {
        throw new PancakeError("PAYMENT_MISMATCH");
      }
    }
    if ((payload.status !== undefined && remote.status !== undefined && remote.status !== payload.status) ||
      ("warehouse_id" in payload && remote.warehouse_id !== undefined && remote.warehouse_id !== payload.warehouse_id)) {
      throw new PancakeError("RESPONSE_MISMATCH");
    }
    confirmedId = job.pancakeOrderId ?? String(remote.id);
  } catch (error) {
    const code = error instanceof PancakeError ? error.code : "UNAVAILABLE";
    if (operation === "CREATE" && code === "ORDER_CLOSED") {
      await completeSync(job, token, "VERIFY", code);
    } else if (operation === "CREATE" && createdOrder) {
      // A verified identity stays linked even when the amounts or status need correction.
      try {
        const id = await getUnclaimedPancakeOrderId(job, createdOrder);
        const needsPaymentSync = order.paymentStatus === "PAID" && order.vietQrReceipt?.currency === "VND";
        await completeSync(job, token, needsPaymentSync ? "PENDING" : "FAILED", code, {
          id, orderStatus: createdOrder.status === payload.status ? order.orderStatus : undefined,
        });
      } catch (linkError) {
        if (!(linkError instanceof PancakeError && linkError.code === "ORDER_ALREADY_LINKED") &&
          !(linkError instanceof Prisma.PrismaClientKnownRequestError && linkError.code === "P2002")) throw linkError;
        await completeSync(job, token, "VERIFY", "ORDER_ALREADY_LINKED");
      }
    } else if (operation === "CREATE" && uncertainCreateCodes.includes(code)) {
      console.warn("[PANCAKE] Create needs verification", { orderId: job.orderId, shopId: job.shopId, code });
      await completeSync(job, token, "VERIFY", "CREATE_UNCERTAIN");
    } else {
      await completeSync(job, token, "FAILED", code);
    }
    return;
  }
  await completeSync(job, token, "SYNCED", null, {
    id: confirmedId,
    // Payment-only updates can finish after an inbound fulfillment change.
    orderStatus: payload.status !== undefined ? order.orderStatus : undefined,
  });
}

export async function dispatchPancakeOrders(ids?: string[]) {
  const { configs } = await getPancakeConnections();
  if (!configs.size) return { configured: false, processed: 0, errors: 0 };
  const jobs = await prisma.pancakeOrderSync.findMany({
    where: {
      shopId: { in: [...configs.keys()] }, ...(ids && { orderId: { in: ids } }),
      AND: [
        { OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }] },
        { OR: [{ status: "PENDING" }, { ...unverifiedCreate, order: paidVietQrOrder }] },
      ],
    },
    take: ids ? undefined : dispatchBatchSize, orderBy: [{ updatedAt: "asc" }, { orderId: "asc" }],
  });
  async function dispatchJob(job: PancakeOrderSync) {
    const config = configs.get(job.shopId)!;
    if (job.status === "PENDING") return syncOrder(job, config);

    const order = await prisma.order.findFirst({
      where: { id: job.orderId, ...paidVietQrOrder },
      select: { orderNumber: true, orderStatus: true, shippingFee: true, discount: true },
    });
    if (!order || await verifyPancakeOrder(job, order, config, { automatic: true }) !== "LINKED") return;

    const linked = await prisma.pancakeOrderSync.findUnique({ where: { orderId: job.orderId } });
    if (linked?.status === "PENDING") await syncOrder(linked, config);
  }
  let errors = 0;
  for (let start = 0; start < jobs.length; start += dispatchBatchSize) {
    const batch = jobs.slice(start, start + dispatchBatchSize);
    const results = await Promise.allSettled(batch.map(dispatchJob));
    errors += results.filter(result => result.status === "rejected").length;
  }
  return { configured: true, processed: jobs.length, errors };
}

export function dispatchPancakeAfterResponse(ids: string[]) {
  if (!ids.length) return;
  after(async () => {
    try {
      const { errors } = await dispatchPancakeOrders(ids);
      if (errors) console.error("[PANCAKE] Some sync jobs could not be processed");
    } catch {
      console.error("[PANCAKE] Background dispatch failed");
    }
  });
}

async function searchPancakeOrderReference(config: PancakeConfig, orderNumber: string, signal?: AbortSignal) {
  const matches = new Set<string>();
  for (let page = 1; page <= 4; page++) {
    const body = await fetchPancake(config, "/orders", {
      query: { search: orderNumber, page_size: "50", page_number: String(page) },
      signal,
    });
    if (!body || typeof body !== "object" || !("data" in body) || !Array.isArray(body.data)) {
      throw new PancakeError("RESPONSE_MISMATCH");
    }
    for (const row of body.data) {
      const candidate = pancakeOrder(row);
      if (candidate && belongsToPancakeShop(candidate, config.shopId) && matchesAuriaReference(candidate, orderNumber)) {
        matches.add(String(candidate.id));
      }
    }
    if (matches.size > 1) throw new PancakeError("AMBIGUOUS_MATCH");
    const totalPages = "total_pages" in body ? Number(body.total_pages) : undefined;
    if (totalPages === undefined ? body.data.length < 50 : totalPages <= page) return matches.values().next().value;
  }
  throw new PancakeError("SEARCH_INCOMPLETE");
}

export async function verifyPancakeOrder(
  job: PancakeOrderSync,
  order: Pick<Order, "orderNumber" | "orderStatus" | "shippingFee" | "discount">,
  config: PancakeConfig,
  { remoteId, automatic = false }: { remoteId?: string; automatic?: boolean } = {},
) {
  if (config.shopId !== job.shopId || job.status !== "VERIFY") return "NOT_AVAILABLE";
  const time = new Date();
  const where = {
    orderId: job.orderId, shopId: job.shopId, status: "VERIFY" as const,
    ...(automatic && unverifiedCreate),
    OR: [{ leaseUntil: null }, { leaseUntil: { lte: time } }],
  };
  const token = randomUUID();
  const claim = await prisma.pancakeOrderSync.updateMany({
    where, data: { leaseToken: token, leaseUntil: new Date(time.getTime() + 45_000) },
  });
  if (!claim.count) return "NOT_AVAILABLE";
  let code: PancakeErrorCode = "NOT_FOUND";
  const claimFilter = { orderId: job.orderId, leaseToken: token };
  try {
    const signal = automatic ? AbortSignal.timeout(10_000) : undefined;
    const id = remoteId ?? await searchPancakeOrderReference(config, order.orderNumber, signal);
    if (id) {
      const candidate = pancakeOrder(await fetchPancake(config, `/orders/${encodeURIComponent(id)}`, { signal }));
      if (!candidate) throw new PancakeError("RESPONSE_MISMATCH");
      if (!matchesPancakeId(candidate, id) || !belongsToPancakeShop(candidate, config.shopId) ||
        !matchesAuriaReference(candidate, order.orderNumber)) throw new PancakeError("REFERENCE_MISMATCH");

      if (automatic && isClosedPancakeOrder(candidate)) throw new PancakeError("ORDER_CLOSED");
      const pancakeOrderId = await getUnclaimedPancakeOrderId(job, candidate);

      const needsReview = !automatic && order.orderStatus !== "CANCELLED" && hasOrderAmountMismatch(candidate, order);
      const link = await prisma.pancakeOrderSync.updateMany({
        where: claimFilter,
        data: {
          ...completePatch(needsReview ? "FAILED" : "PENDING", needsReview ? "ORDER_TOTAL_MISMATCH" : null),
          pancakeOrderId,
          // Payment recovery preserves the current fulfillment status in Pancake.
          ...(automatic && { lastOrderStatus: order.orderStatus }),
        },
      });
      if (!link.count) return "NOT_AVAILABLE";
      return needsReview ? "LINKED_REVIEW" : "LINKED";
    }
  } catch (error) {
    code = error instanceof PancakeError ? error.code : "UNAVAILABLE";
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") code = "ORDER_ALREADY_LINKED";
  }
  await prisma.pancakeOrderSync.updateMany({
    where: claimFilter, data: completePatch("VERIFY", code),
  });
  return "NEEDS_VERIFICATION";
}
