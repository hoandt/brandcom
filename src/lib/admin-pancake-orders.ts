import { Prisma, type PancakeSyncStatus } from "@/generated/prisma/client";
import { DELETED_ORDER_STATUS, type AdminPancakeFilter, type AdminPancakeStatus } from "@/lib/order-management";
import { getPancakeConnections } from "@/lib/pancake-settings.server";
import { prisma } from "@/lib/prisma";

const jobSelect = {
  orderId: true, shopId: true, status: true, pancakeOrderId: true, errorCode: true,
} satisfies Prisma.PancakeOrderSyncSelect;
type Job = Prisma.PancakeOrderSyncGetPayload<{ select: typeof jobSelect }>;
type Connections = Awaited<ReturnType<typeof getPancakeConnections>>;
const retryable: PancakeSyncStatus[] = ["FAILED", "SKIPPED"];
const reviewErrors = ["ORDER_TOTAL_MISMATCH", "PAYMENT_MISMATCH"];

export function pancakeOrderFilter(sync: AdminPancakeFilter): Prisma.OrderWhereInput {
  if (sync === "ALL") return {};
  if (sync === "NOT_SYNCED") return { pancakeSync: null };
  if (sync === "LINKED_REVIEW") {
    return { pancakeSync: { is: { status: "FAILED", pancakeOrderId: { not: "" }, errorCode: { in: reviewErrors } } } };
  }
  if (sync === "FAILED") {
    return { pancakeSync: { is: {
      status: "FAILED",
      OR: [{ pancakeOrderId: null }, { pancakeOrderId: "" }, { errorCode: null }, { errorCode: { notIn: reviewErrors } }],
    } } };
  }
  return { pancakeSync: { is: { status: sync } } };
}

export const unavailablePancakeStatus: AdminPancakeStatus = {
  status: "UNAVAILABLE", configured: false, canSync: false,
};

function orderSyncState(orderStatus: string, job: Job | undefined, connections: Connections): AdminPancakeStatus {
  const shopId = job?.shopId ?? connections.defaultShopId;
  const configured = shopId !== null && connections.configs.has(shopId);
  const needsReview = job?.status === "FAILED" && job.pancakeOrderId && reviewErrors.includes(job.errorCode ?? "");
  return {
    status: needsReview ? "LINKED_REVIEW" : job?.status ?? "NOT_SYNCED",
    configured,
    canSync: configured && orderStatus !== DELETED_ORDER_STATUS &&
      (orderStatus !== "CANCELLED" || Boolean(job?.pancakeOrderId)) && (!job || retryable.includes(job.status)),
  };
}

export async function getAdminPancakeStatuses(
  orders: { id: string; orderStatus: string }[],
  db: Prisma.TransactionClient = prisma,
  watchPendingOrders?: Prisma.OrderWhereInput,
) {
  const statuses = new Map<string, AdminPancakeStatus>();
  let hasPendingSync = false;
  if (!orders.length && !watchPendingOrders) return { statuses, hasPendingSync };
  try {
    const [connections, jobs] = await Promise.all([
      getPancakeConnections(db),
      db.pancakeOrderSync.findMany({ where: { orderId: { in: orders.map(order => order.id) } }, select: jobSelect }),
    ]);
    const byOrder = new Map(jobs.map(job => [job.orderId, job]));
    for (const order of orders) statuses.set(order.id, orderSyncState(order.orderStatus, byOrder.get(order.id), connections));
    hasPendingSync = jobs.some(job => job.status === "PENDING" && connections.configs.has(job.shopId));
    // A pending order outside the current sync filter can enter its results when the worker finishes.
    if (!hasPendingSync && watchPendingOrders && connections.configs.size) {
      hasPendingSync = Boolean(await db.pancakeOrderSync.findFirst({
        where: { status: "PENDING", shopId: { in: [...connections.configs.keys()] }, order: watchPendingOrders },
        select: { orderId: true },
      }));
    }
  } catch (error) {
    // The orders list is also used in installations without the Pancake migration.
    if (watchPendingOrders || !(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021")) throw error;
  }
  return { statuses, hasPendingSync };
}

export function queueBulkPancakeOrders(ids: string[]) {
  return prisma.$transaction(async tx => {
    const connections = await getPancakeConnections(tx);
    if (!connections.configs.size) return [];
    const orders = await tx.order.findMany({
      where: { id: { in: ids }, orderStatus: { not: DELETED_ORDER_STATUS } },
      select: { id: true, orderStatus: true, pancakeSync: { select: jobSelect } },
    });
    const newJobs: { orderId: string; shopId: number }[] = [];
    const retryIds: string[] = [];
    for (const order of orders) {
      if (!orderSyncState(order.orderStatus, order.pancakeSync ?? undefined, connections).canSync) continue;
      if (order.pancakeSync) retryIds.push(order.id);
      else if (connections.defaultShopId !== null) newJobs.push({ orderId: order.id, shopId: connections.defaultShopId });
    }
    const created = newJobs.length ? await tx.pancakeOrderSync.createManyAndReturn({
      data: newJobs, skipDuplicates: true, select: { orderId: true },
    }) : [];
    const retried = retryIds.length ? await tx.pancakeOrderSync.updateManyAndReturn({
      where: { orderId: { in: retryIds }, status: { in: retryable } },
      data: { status: "PENDING", errorCode: null, revision: { increment: 1 } },
      select: { orderId: true },
    }) : [];
    return [...created, ...retried].map(job => job.orderId);
  }, { isolationLevel: "Serializable" });
}
