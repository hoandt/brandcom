import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { requireAdminApi } from "@/lib/admin-authorization";
import { restoreOrderInventory } from "@/lib/inventory";
import {
  ADMIN_ORDERS_PAGE_SIZE, ADMIN_ORDER_STATUSES, ADMIN_PAYMENT_STATUSES,
  DELETED_ORDER_STATUS, canBulkDeleteOrder, type AdminOrdersPage,
} from "@/lib/order-management";
import { dispatchPancakeAfterResponse, queuePancakeOrders } from "@/lib/pancake-orders";
import { dispatchOrderWebhooksAfterResponse, enqueueOrderWebhookBatch } from "@/lib/order-webhooks";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { getStoreSettings } from "@/lib/store-settings";
import { getVietQrTransferReports } from "@/lib/vietqr-transfer-reports";
import { isVietQrPaymentMethod } from "@/lib/vietqr";

const filters = z.object({
  status: z.enum(ADMIN_ORDER_STATUSES),
  payment: z.enum(ADMIN_PAYMENT_STATUSES),
  cursor: z.string().min(1).max(128).optional(),
});
const deleteOrders = z.object({
  ids: z.array(z.string().min(1).max(128)).min(1).max(ADMIN_ORDERS_PAGE_SIZE),
});

class OrderSelectionChanged extends Error {}

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStoreHeaders });
}

export async function GET(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const query = new URL(request.url).searchParams;
  const parsed = filters.safeParse({
    status: query.get("status") ?? "ALL",
    payment: query.get("payment") ?? "ALL",
    cursor: query.get("cursor") ?? undefined,
  });
  if (!parsed.success) return failure("invalidFilters", 400);

  const { status, payment, cursor } = parsed.data;
  try {
    const [rows, { currency }] = await Promise.all([
      prisma.order.findMany({
        where: {
          orderStatus: status === "ALL" ? { not: DELETED_ORDER_STATUS } : status,
          ...(payment !== "ALL" && { paymentStatus: payment }),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...(cursor && { cursor: { id: cursor }, skip: 1 }),
        take: ADMIN_ORDERS_PAGE_SIZE + 1,
        select: {
          id: true, orderNumber: true, customerName: true, customerPhone: true, totalAmount: true,
          createdAt: true, paymentMethod: true, paymentStatus: true, orderStatus: true,
        },
      }),
      getStoreSettings(),
    ]);
    const pageRows = rows.slice(0, ADMIN_ORDERS_PAGE_SIZE);
    const reports = await getVietQrTransferReports(pageRows
      .filter((order) => order.paymentStatus === "PENDING" && isVietQrPaymentMethod(order.paymentMethod))
      .map(({ id }) => id));
    const orders = pageRows.map(({ createdAt, totalAmount, ...order }) => ({
      ...order, createdAt: createdAt.toISOString(), totalAmount: totalAmount.toString(), transferReportedAt: reports.get(order.id) ?? null,
    }));
    const nextCursor = rows.length > ADMIN_ORDERS_PAGE_SIZE ? orders.at(-1)?.id ?? null : null;
    return NextResponse.json({ orders, currency, nextCursor } satisfies AdminOrdersPage, { headers: noStoreHeaders });
  } catch (error) {
    console.error("[ADMIN_ORDERS] List could not be loaded", error);
    return failure("loadFailed", 500);
  }
}

export async function DELETE(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const parsed = deleteOrders.safeParse(await request.json().catch(() => null));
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
