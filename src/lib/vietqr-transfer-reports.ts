import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import type { StorefrontCustomer } from "@/lib/storefront-order-access";
import { isVietQrPaymentMethod } from "@/lib/vietqr";

type LockedOrder = {
  id: string;
  orderStatus: string;
  paymentStatus: string;
  paymentMethod: string;
};

export function isTransferReportTableMissing(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

export async function getVietQrTransferReports(orderIds: string[]) {
  if (orderIds.length === 0) return new Map<string, string>();

  try {
    const rows = await prisma.vietQrTransferReport.findMany({
      where: { orderId: { in: orderIds } },
      select: { orderId: true, reportedAt: true },
    });
    return new Map(rows.map(({ orderId, reportedAt }) => [orderId, reportedAt.toISOString()]));
  } catch (error) {
    if (isTransferReportTableMissing(error)) return new Map<string, string>();
    throw error;
  }
}

export function reportVietQrTransfer(orderId: string, { id, email }: StorefrontCustomer) {
  return prisma.$transaction(async (tx) => {
    // Use the same order-row lock as the bank callback before accepting a report.
    const [order] = await tx.$queryRaw<LockedOrder[]>`
      SELECT o.id, o."orderStatus", o."paymentStatus", o."paymentMethod"
      FROM "Order" AS o
      WHERE o.id = ${orderId}
        AND o."orderStatus" <> ${DELETED_ORDER_STATUS}
        AND (o."userId" = ${id} OR (o."userId" IS NULL AND o."customerEmail" = ${email}))
      FOR UPDATE OF o
    `;
    if (!order) return { status: 404 } as const;
    if (order.paymentStatus !== "PENDING" || order.orderStatus === "CANCELLED" ||
        !isVietQrPaymentMethod(order.paymentMethod)) return { status: 409 } as const;

    const { reportedAt } = await tx.vietQrTransferReport.upsert({
      where: { orderId },
      update: {},
      create: { orderId },
      select: { reportedAt: true },
    });
    return { status: 200, transferReportedAt: reportedAt.toISOString() } as const;
  });
}
