import { createHash } from "node:crypto";
import { Prisma, type Order } from "@/generated/prisma/client";
import { getCassoTransferMemo, matchesCassoTransfer, type CassoStatement } from "@/lib/casso-statement-data";
import { configuredCassoConnections } from "@/lib/casso-transactions-config";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { dispatchOrderWebhooksAfterResponse } from "@/lib/order-webhooks";
import { dispatchPancakeAfterResponse } from "@/lib/pancake-orders";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/lib/store-settings";
import { getVietQrOrderPayment, isVietQrPaymentMethod } from "@/lib/vietqr";
import { recordVerifiedVietQrPayment } from "@/lib/vietqr-payment-confirmation";

type OrderPayment = Pick<Order, "id" | "orderNumber" | "paymentMethod" | "paymentStatus" | "orderStatus" | "totalAmount" | "vietQrPayment">;

function canReconcile(order: OrderPayment) {
  return isVietQrPaymentMethod(order.paymentMethod) && order.paymentStatus === "PENDING" &&
    order.orderStatus !== "CANCELLED" && order.orderStatus !== DELETED_ORDER_STATUS;
}

export async function reconcileCassoOrderPayment(order: OrderPayment, connectionIds?: string[]) {
  if (!canReconcile(order)) return null;
  const payment = getVietQrOrderPayment(order);
  if (!payment) return null;
  const connections = connectionIds ?? configuredCassoConnections().map(({ id }) => id);
  if (!connections.length) return null;

  const { recipient, amount } = payment;
  const candidates = await prisma.cassoStatementTransaction.findMany({
    where: {
      connectionId: { in: connections },
      accountNumber: recipient.accountNumber,
      description: { contains: recipient.transferContent, mode: "insensitive" },
    },
    orderBy: [{ bookedAt: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    select: { id: true, accountNumber: true, amount: true, currency: true, description: true, direction: true, bookedAt: true, raw: true },
  });
  const transfer = candidates.find((candidate) => matchesCassoTransfer(candidate, payment));
  if (!transfer) return null;
  if (order.vietQrPayment == null && (await getStoreSettings()).currency !== "VND") return null;

  const transactionId = `casso:${transfer.id}`;
  const bankReceivedAt = transfer.bookedAt ? new Date(transfer.bookedAt) : null;
  try {
    return await prisma.$transaction(async (tx) => {
      // Share the order lock used by callbacks and transfer reports.
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
      if (!locked) return null;
      const current = await tx.order.findUniqueOrThrow({ where: { id: locked.id } });
      if (!canReconcile(current)) return null;
      const currentPayment = getVietQrOrderPayment(current);
      if (!currentPayment || currentPayment.recipient.bankBin !== recipient.bankBin || !matchesCassoTransfer(transfer, currentPayment)) return null;

      const previous = await tx.vietQrPaymentReceipt.findFirst({
        where: { OR: [{ transactionId }, { orderId: current.id }] }, select: { transactionId: true },
      });
      if (previous) return null;

      const result = await recordVerifiedVietQrPayment(tx, current, { transactionId, amount, currency: "VND" });
      await tx.vietQrCallbackLog.create({ data: {
        source: "casso-statement",
        payloadHash: createHash("sha256").update(transfer.raw).digest("hex"),
        transactionId,
        orderId: current.id,
        orderNumber: current.orderNumber,
        orderReference: currentPayment.recipient.transferContent,
        bankCode: recipient.bankBin,
        accountLastFour: recipient.accountNumber.slice(-4),
        bankReceivedAt: bankReceivedAt && Number.isFinite(bankReceivedAt.getTime()) ? bankReceivedAt : null,
        amount,
        expectedAmount: current.totalAmount,
        currency: "VND",
        paymentStatus: "PAID",
        outcome: "PAID",
        httpStatus: 200,
      } });
      return result;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
    throw error;
  }
}

type ReconciledPayment = NonNullable<Awaited<ReturnType<typeof reconcileCassoOrderPayment>>>;

export function dispatchCassoPayments(payments: ReconciledPayment[]) {
  dispatchOrderWebhooksAfterResponse(payments.flatMap(({ webhookEventIds }) => webhookEventIds));
  dispatchPancakeAfterResponse(payments.map(({ paidOrder }) => paidOrder.id));
}

export async function reconcileImportedCassoStatement(connectionId: string, statement: CassoStatement) {
  const references = new Set<string>();
  for (const { description } of statement.transactions) {
    const memo = getCassoTransferMemo(description);
    if (memo) references.add(memo);
  }
  if (!references.size) return [];

  const memos = [...references];
  const orders = await prisma.$queryRaw<OrderPayment[]>`
    SELECT id, "orderNumber", "paymentMethod", "paymentStatus", "orderStatus", "totalAmount", "vietQrPayment"
    FROM "Order"
    WHERE "paymentStatus" = 'PENDING' AND "paymentMethod" IN ('VIETQR', 'VNPAY')
      AND "orderStatus" NOT IN ('CANCELLED', ${DELETED_ORDER_STATUS})
      AND ("orderNumber" = ANY(${memos}::text[]) OR upper("vietQrPayment"->>'transferContent') = ANY(${memos}::text[]))
  `;

  const payments: ReconciledPayment[] = [];
  for (const order of orders) {
    const payment = await reconcileCassoOrderPayment(order, [connectionId]).catch(() => {
      console.error("[CASSO_RECONCILIATION] Could not confirm a payment from the saved statement");
      return null;
    });
    if (payment) payments.push(payment);
  }
  return payments;
}
