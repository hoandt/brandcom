import { createHash } from "node:crypto";
import { findBank } from "vietqr";
import { Prisma, type CassoBalanceEvent, type Order } from "@/generated/prisma/client";
import { readBalanceHookDirectory } from "@/lib/casso-balance-hook-config";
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
type CheckoutPayment = NonNullable<ReturnType<typeof getVietQrOrderPayment>>;
type CassoTransfer = Parameters<typeof matchesCassoTransfer>[0] & {
  transactionId: string;
  bankReceivedAt: Date | null;
  raw: string;
  source: "casso-statement" | "casso-balance-hook";
  bankCode?: string;
};
const liveBalanceHookEnvironments = ["prod", "production", "live"];

function canReconcile(order: OrderPayment) {
  return isVietQrPaymentMethod(order.paymentMethod) && order.paymentStatus === "PENDING" &&
    order.orderStatus !== "CANCELLED" && order.orderStatus !== DELETED_ORDER_STATUS;
}

function matchesPayment(transfer: CassoTransfer, payment: CheckoutPayment) {
  return (!transfer.bankCode || transfer.bankCode === findBank(payment.recipient.bankBin)?.code) &&
    matchesCassoTransfer(transfer, payment);
}

async function reconcileCassoTransfer(order: OrderPayment, payment: CheckoutPayment, transfer: CassoTransfer) {
  const { recipient, amount } = payment;
  if (order.vietQrPayment == null && (await getStoreSettings()).currency !== "VND") return null;

  const { transactionId, bankReceivedAt, source } = transfer;
  try {
    return await prisma.$transaction(async (tx) => {
      // Share the order lock used by callbacks and transfer reports.
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
      if (!locked) return null;
      const current = await tx.order.findUniqueOrThrow({ where: { id: locked.id } });
      if (!canReconcile(current)) return null;
      const currentPayment = getVietQrOrderPayment(current);
      if (!currentPayment || currentPayment.recipient.bankBin !== recipient.bankBin ||
          !current.totalAmount.equals(amount) || !matchesPayment(transfer, currentPayment)) return null;

      const previous = await tx.vietQrPaymentReceipt.findFirst({
        where: { OR: [{ transactionId }, { orderId: current.id }] }, select: { transactionId: true },
      });
      if (previous) return null;

      const result = await recordVerifiedVietQrPayment(tx, current, { transactionId, amount, currency: "VND" });
      await tx.vietQrCallbackLog.create({ data: {
        source,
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

function balanceHookTransfer(event: Pick<CassoBalanceEvent, "id" | "amount" | "accountNumber" | "description" | "currency" | "transactionDatetime" | "rawJson" | "bankName">): CassoTransfer {
  const bankName = event.bankName?.trim();
  const bankIdentifier = bankName?.toLowerCase() === "acb biz official" ? "ACB" : bankName;
  return {
    source: "casso-balance-hook",
    transactionId: `casso-balance:${event.id}`,
    bankReceivedAt: event.transactionDatetime,
    accountNumber: event.accountNumber,
    amount: event.amount.toString(),
    description: event.description,
    currency: event.currency,
    direction: null,
    raw: event.rawJson,
    bankCode: bankIdentifier ? findBank(bankIdentifier)?.code : undefined,
  };
}

export async function reconcileCassoOrderPayment(order: OrderPayment, connectionIds?: string[]) {
  if (!canReconcile(order)) return null;
  const payment = getVietQrOrderPayment(order);
  if (!payment) return null;
  const { recipient, amount } = payment;
  const statementConnections = connectionIds ?? configuredCassoConnections().map(({ id }) => id);
  if (statementConnections.length) {
    const candidates = await prisma.cassoStatementTransaction.findMany({
      where: {
        connectionId: { in: statementConnections },
        accountNumber: recipient.accountNumber,
        description: { contains: recipient.transferContent, mode: "insensitive" },
      },
      orderBy: [{ bookedAt: { sort: "asc", nulls: "last" } }, { id: "asc" }],
      select: { id: true, accountNumber: true, amount: true, currency: true, description: true, direction: true, bookedAt: true, raw: true },
    });
    const transfer = candidates.find((candidate) => matchesCassoTransfer(candidate, payment));
    if (transfer) return reconcileCassoTransfer(order, payment, {
      ...transfer,
      source: "casso-statement",
      transactionId: `casso:${transfer.id}`,
      bankReceivedAt: transfer.bookedAt ? new Date(transfer.bookedAt) : null,
    });
  }
  if (connectionIds) return null;

  const accounts = readBalanceHookDirectory().connections.map(({ accountId }) => accountId);
  if (!accounts.length) return null;
  const events = await prisma.cassoBalanceEvent.findMany({
    where: {
      accountId: { in: accounts },
      accountNumber: recipient.accountNumber,
      amount, currency: "VND",
      environment: { in: liveBalanceHookEnvironments },
      description: { contains: recipient.transferContent, mode: "insensitive" },
    },
    orderBy: [{ transactionDatetime: "asc" }, { id: "asc" }],
    select: { id: true, amount: true, accountNumber: true, description: true, currency: true, transactionDatetime: true, rawJson: true, bankName: true },
  });
  const transfer = events.map(balanceHookTransfer).find((candidate) => matchesPayment(candidate, payment));
  return transfer ? reconcileCassoTransfer(order, payment, transfer) : null;
}

type ReconciledPayment = NonNullable<Awaited<ReturnType<typeof reconcileCassoTransfer>>>;

export function dispatchCassoPayments(payments: ReconciledPayment[]) {
  dispatchOrderWebhooksAfterResponse(payments.flatMap(({ webhookEventIds }) => webhookEventIds));
  dispatchPancakeAfterResponse(payments.map(({ paidOrder }) => paidOrder.id));
}

export async function onBalanceChanged(event: CassoBalanceEvent) {
  if (!liveBalanceHookEnvironments.includes(event.environment) || event.currency !== "VND" ||
      !event.amount.isPositive() || !event.amount.isInteger()) return;
  const memo = getCassoTransferMemo(event.description);
  if (!memo) return;

  const orders = await prisma.$queryRaw<OrderPayment[]>`
    SELECT id, "orderNumber", "paymentMethod", "paymentStatus", "orderStatus", "totalAmount", "vietQrPayment"
    FROM "Order"
    WHERE "paymentStatus" = 'PENDING' AND "paymentMethod" IN ('VIETQR', 'VNPAY')
      AND "orderStatus" NOT IN ('CANCELLED', ${DELETED_ORDER_STATUS})
      AND "totalAmount" = ${event.amount}
      AND (
        (upper("vietQrPayment"->>'transferContent') = ${memo} AND "vietQrPayment"->>'accountNumber' = ${event.accountNumber})
        OR ("vietQrPayment" IS NULL AND left(regexp_replace(upper("orderNumber"), '[^A-Z0-9]', '', 'g'), 50) = ${memo})
      )
  `;
  const transfer = balanceHookTransfer(event);
  const matches = orders.flatMap((order) => {
    const payment = getVietQrOrderPayment(order);
    return payment && matchesPayment(transfer, payment) ? [{ order, payment }] : [];
  });
  if (matches.length !== 1) return;
  const [{ order, payment }] = matches;
  const result = await reconcileCassoTransfer(order, payment, transfer);
  if (result) dispatchCassoPayments([result]);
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
