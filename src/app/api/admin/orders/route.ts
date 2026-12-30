import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { requireAdminApi } from "@/lib/admin-authorization";
import { getAdminPancakeStatuses, pancakeOrderFilter, queueBulkPancakeOrders, unavailablePancakeStatus } from "@/lib/admin-pancake-orders";
import { restoreOrderInventory } from "@/lib/inventory";
import {
  ADMIN_ORDERS_PAGE_SIZE, ADMIN_ORDER_STATUSES, ADMIN_PANCAKE_FILTERS, ADMIN_PAYMENT_STATUSES,
  DELETED_ORDER_STATUS, canBulkDeleteOrder, type AdminOrdersPage,
} from "@/lib/order-management";
import { dispatchPancakeAfterResponse, queuePancakeOrders } from "@/lib/pancake-orders";
import { dispatchOrderWebhooksAfterResponse, enqueueOrderWebhookBatch } from "@/lib/order-webhooks";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { getStoreSettings } from "@/lib/store-settings";
import { getVietQrTransferReports } from "@/lib/vietqr-transfer-reports";
import { isVietQrPaymentMethod } from "@/lib/vietqr";

export const maxDuration = 120;

const filters = z.object({
  status: z.enum(ADMIN_ORDER_STATUSES),
  payment: z.enum(ADMIN_PAYMENT_STATUSES),
  sync: z.enum(ADMIN_PANCAKE_FILTERS),
  cursor: z.string().min(1).max(128).optional(),
});
const orderSelection = z.object({
  ids: z.array(z.string().min(1).max(128)).min(1).max(ADMIN_ORDERS_PAGE_SIZE),
});
const syncOrders = orderSelection.extend({ action: z.literal("syncPancake") });

class OrderSelectionChanged extends Error {}

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStoreHeaders });
}

async function loadOrderPage(db: Prisma.TransactionClient, { status, payment, sync, cursor }: z.infer<typeof filters>) {
  const orderWhere: Prisma.OrderWhereInput = {
    orderStatus: { not: DELETED_ORDER_STATUS },
    ...(payment !== "ALL" && { paymentStatus: payment }),
  };
  const filteredWhere = { ...orderWhere, ...pancakeOrderFilter(sync) };
  const anchor = cursor ? await db.order.findUnique({ where: { id: cursor }, select: { id: true, createdAt: true } }) : null;
  const pageQuery = cursor && !anchor ? [] : db.order.findMany({
    where: {
      ...filteredWhere,
      ...(status !== "ALL" && { orderStatus: status }),
      // Keep the page boundary even when the cursor order changes sync status.
      ...(anchor && { OR: [
        { createdAt: { lt: anchor.createdAt } },
        { createdAt: anchor.createdAt, id: { lt: anchor.id } },
      ] }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: ADMIN_ORDERS_PAGE_SIZE + 1,
    select: {
      id: true, orderNumber: true, customerName: true, customerPhone: true, totalAmount: true,
      createdAt: true, paymentMethod: true, paymentStatus: true, orderStatus: true,
    },
  });
  const [rows, groups] = await Promise.all([
    pageQuery,
    db.order.groupBy({ by: ["orderStatus"], where: filteredWhere, _count: { _all: true } }),
  ]);
  const byStatus = new Map(groups.map(group => [group.orderStatus, group._count._all]));
  const total = groups.reduce((sum, group) => sum + group._count._all, 0);
  const statusCounts = Object.fromEntries(ADMIN_ORDER_STATUSES.map(value => [value, value === "ALL" ? total : byStatus.get(value) ?? 0]));
  if (cursor && !anchor) return { orders: [], nextCursor: null, hasPendingSync: false, statusCounts };
  const pageRows = rows.slice(0, ADMIN_ORDERS_PAGE_SIZE);
  const { statuses, hasPendingSync } = await getAdminPancakeStatuses(pageRows, db, sync === "ALL" ? undefined : orderWhere);
  return {
    orders: pageRows.map(order => ({ ...order, pancake: statuses.get(order.id) ?? unavailablePancakeStatus })),
    nextCursor: rows.length > ADMIN_ORDERS_PAGE_SIZE ? pageRows.at(-1)!.id : null,
    hasPendingSync,
    statusCounts,
  };
}

export async function GET(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const query = new URL(request.url).searchParams;
  const parsed = filters.safeParse({
    status: query.get("status") ?? "ALL",
    payment: query.get("payment") ?? "ALL",
    sync: query.get("sync") ?? "ALL",
    cursor: query.get("cursor") ?? undefined,
  });
  if (!parsed.success) return failure("invalidFilters", 400);

  try {
    const [page, { currency }] = await Promise.all([
      parsed.data.sync === "ALL" ? loadOrderPage(prisma, parsed.data) :
        prisma.$transaction(tx => loadOrderPage(tx, parsed.data), { isolationLevel: "RepeatableRead" }),
      getStoreSettings(),
    ]);
    const reports = await getVietQrTransferReports(page.orders
      .filter((order) => order.paymentStatus === "PENDING" && isVietQrPaymentMethod(order.paymentMethod))
      .map(({ id }) => id));
    const orders = page.orders.map(({ createdAt, totalAmount, ...order }) => ({
      ...order, createdAt: createdAt.toISOString(), totalAmount: totalAmount.toString(), transferReportedAt: reports.get(order.id) ?? null,
    }));
    return NextResponse.json({ ...page, orders, currency } satisfies AdminOrdersPage, { headers: noStoreHeaders });
  } catch (error) {
    if (parsed.data.sync !== "ALL" && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      return failure("syncFilterUnavailable", 503);
    }
    console.error("[ADMIN_ORDERS] List could not be loaded", error);
    return failure("loadFailed", 500);
  }
}

export async function POST(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const parsed = syncOrders.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return failure("invalidSelection", 400);
  const ids = [...new Set(parsed.data.ids)];
  try {
    const queued = await queueBulkPancakeOrders(ids);
    dispatchPancakeAfterResponse(queued);
    return NextResponse.json({ queued: queued.length, skipped: ids.length - queued.length }, {
      status: queued.length ? 202 : 200, headers: noStoreHeaders,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return failure("ordersChanged", 409);
    console.error("[ADMIN_ORDERS] Bulk Pancake sync failed", error);
    return failure("syncFailed", 503);
  }
}

export async function DELETE(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const parsed = orderSelection.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return failure("invalidSelection", 400);
  const ids = [...new Set(parsed.data.ids)];

  try {
    const result = await prisma.$transaction(async (tx) => {
      const orders = await tx.order.findMany({
        where: { id: { in: ids } },
        select: { id: true, orderStatus: true, paymentStatus: true },
      });
      const visible = orders.filter((order) => order.orderStatus !== DELETED_ORDER_STATUS);
      if (orders.length !== ids.length || visible.some((order) => !canBulkDeleteOrder(order.orderStatus))) {
        throw new OrderSelectionChanged();
      }
      if (!visible.length) return { deleted: 0, webhookEventIds: [] };

      const processing = visible.filter((order) => order.orderStatus === "PROCESSING");
      let webhookEventIds: string[] = [];
      if (processing.length) {
        const processingIds = processing.map(({ id }) => id);
        const items = await tx.orderItem.findMany({
          where: { orderId: { in: processingIds } },
          select: {
            id: true, orderId: true, variantId: true, quantity: true, sku: true, price: true,
            allocations: { select: { warehouseId: true, quantity: true } },
          },
        });
        await restoreOrderInventory(tx, items);
        const cancelled = await tx.order.updateManyAndReturn({
          where: { id: { in: processingIds }, orderStatus: "PROCESSING" },
          data: { orderStatus: "CANCELLED" },
        });
        if (cancelled.length !== processingIds.length) throw new OrderSelectionChanged();
        const previousById = new Map(processing.map((order) => [order.id, order]));
        webhookEventIds = await enqueueOrderWebhookBatch(tx, cancelled.map((order) => ({
          order,
          previous: previousById.get(order.id)!,
          items: items.filter(({ orderId }) => orderId === order.id),
        })));
      }

      const { count } = await tx.order.updateMany({
        where: { id: { in: visible.map(({ id }) => id) }, orderStatus: "CANCELLED" },
        data: { orderStatus: DELETED_ORDER_STATUS },
      });
      if (count !== visible.length) throw new OrderSelectionChanged();
      await queuePancakeOrders(tx, visible.map(({ id }) => id));
      return { deleted: count, webhookEventIds };
    }, { isolationLevel: "Serializable" });

    dispatchOrderWebhooksAfterResponse(result.webhookEventIds);
    dispatchPancakeAfterResponse(ids);
    return NextResponse.json({ deleted: result.deleted }, { headers: noStoreHeaders });
  } catch (error) {
    if (error instanceof OrderSelectionChanged || error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return failure("ordersChanged", 409);
    }
    console.error("[ADMIN_ORDERS] Bulk delete failed", error);
    return failure("deleteFailed", 500);
  }
}
