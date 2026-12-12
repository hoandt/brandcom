import { findBank } from "vietqr";
import type { Order, Prisma } from "@/generated/prisma/client";
import { checkoutVietQrReferencePattern } from "@/lib/checkout-vietqr-reference";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { enqueueOrderWebhooks } from "@/lib/order-webhooks";
import { queuePancakeOrders } from "@/lib/pancake-orders";
import { normalizeBankCode } from "@/lib/vietqr-banking-transfer";
import { getVietQrConfig, getVietQrOrderRecipient, getVietQrTransferContent, isVietQrPaymentMethod } from "@/lib/vietqr";

export type VietQrAudit = Omit<Prisma.VietQrCallbackLogCreateInput, "outcome" | "httpStatus">;
export type VietQrVerification = Pick<Prisma.VietQrCallbackLogCreateInput, "orderId" | "orderNumber" | "expectedAmount" | "paymentStatus"> & {
  code: string;
  status: number;
  webhookEventIds?: string[];
};
export type ReportedRecipient = { shopAccount: string; accountNumber: string; bankCode: string };

export async function recordVietQrVerification(db: Pick<Prisma.TransactionClient, "vietQrCallbackLog">, audit: VietQrAudit, result: VietQrVerification) {
  const { orderId, orderNumber, expectedAmount, paymentStatus, code, status } = result;
  await db.vietQrCallbackLog.create({
    data: { ...audit, orderId, orderNumber, expectedAmount, paymentStatus, outcome: code, httpStatus: status },
  });
}

// Both payment sources verify the transfer and lock the order before recording it.
export async function recordVerifiedVietQrPayment(
  tx: Prisma.TransactionClient,
  order: Order,
  payment: { transactionId: string; amount: number; currency: string },
) {
  await tx.vietQrPaymentReceipt.create({ data: { ...payment, orderId: order.id } });
  const paidOrder = await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "PAID" } });
  await queuePancakeOrders(tx, [paidOrder.id]);
  const webhookEventIds = await enqueueOrderWebhooks(tx, paidOrder, { currency: payment.currency, previous: order });
  return { paidOrder, webhookEventIds };
}

export async function confirmVietQrPayment(
  tx: Prisma.TransactionClient,
  payment: { orderNumber: string; transactionId: string; amount: number; currency: "VND" },
  store: { currency: string; orderPrefix: string },
  reportedRecipient?: ReportedRecipient,
  expectedOrder?: { id: string; transferContent: string },
): Promise<VietQrVerification> {
  const { orderNumber: reference, transactionId, amount, currency } = payment;
  const legacyPrefix = reportedRecipient ? store.orderPrefix : "";
  const bankPrefix = getVietQrTransferContent(legacyPrefix);
  const legacy = bankPrefix && reference.startsWith(bankPrefix)
    ? /^(\d{13})(\d{1,3})$/.exec(reference.slice(bankPrefix.length))
    : null;
  const canonical = legacy ? `${legacyPrefix}-${legacy[1]}-${legacy[2]}` : reference;
  // Serialize payment confirmation against other callbacks and order updates.
  const matches = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Order" WHERE "orderNumber" IN (${reference}, ${canonical}) ORDER BY id FOR UPDATE
  `;
  if (matches.length > 1) return { code: "AMBIGUOUS_ORDER_REFERENCE", status: 422 };

  const order = matches[0] ? await tx.order.findUniqueOrThrow({ where: { id: matches[0].id } }) : null;
  const match = order ? {
    orderId: order.id, orderNumber: order.orderNumber, expectedAmount: order.totalAmount, paymentStatus: order.paymentStatus,
  } : {};
  if (expectedOrder && (!order || order.id !== expectedOrder.id ||
      getVietQrOrderRecipient(order)?.transferContent.toUpperCase() !== expectedOrder.transferContent.toUpperCase())) {
    return { ...match, code: "ORDER_REFERENCE_CHANGED", status: 409 };
  }

  const savedRecipient = order?.vietQrPayment != null ? getVietQrOrderRecipient(order) : null;
  if (!savedRecipient && store.currency !== currency) return { ...match, code: "CURRENCY_MISMATCH", status: 422 };

  if (reportedRecipient) {
    const legacy = order?.vietQrPayment == null ? getVietQrConfig() : null;
    const recipient = savedRecipient ?? (legacy?.configured ? legacy.config : null);
    if (!recipient) return { ...match, code: "NOT_CONFIGURED", status: 503 };

    const { bankBin, accountNumber } = recipient;
    const bank = findBank(bankBin);
    const bankCodes = [bankBin, bank?.code, bank?.shortName];
    if (reportedRecipient.shopAccount !== accountNumber || reportedRecipient.accountNumber !== accountNumber ||
        !bankCodes.some((code) => code && normalizeBankCode(code) === reportedRecipient.bankCode)) {
      return { ...match, code: "RECIPIENT_MISMATCH", status: 422 };
    }
  }

  const receipt = await tx.vietQrPaymentReceipt.findUnique({ where: { transactionId } });
  if (receipt) {
    if (receipt.orderId === order?.id && receipt.amount.equals(amount) && receipt.currency === currency) {
      return { ...match, code: "ALREADY_APPLIED", status: 200 };
    }
    return { ...match, code: "TRANSACTION_CONFLICT", status: 409 };
  }
  if (!order) {
    return checkoutVietQrReferencePattern.test(reference)
      ? { code: "PAYMENT_ORDER_PENDING", status: 503 }
      : { code: "ORDER_NOT_FOUND", status: 404 };
  }
  if (!isVietQrPaymentMethod(order.paymentMethod)) return { ...match, code: "WRONG_PAYMENT_METHOD", status: 409 };
  if (order.orderStatus === "CANCELLED" || order.orderStatus === DELETED_ORDER_STATUS || order.paymentStatus !== "PENDING") {
    return { ...match, code: "ORDER_REQUIRES_REVIEW", status: 409 };
  }
  if (!order.totalAmount.equals(amount)) return { ...match, code: "AMOUNT_MISMATCH", status: 422 };

  const { paidOrder, webhookEventIds } = await recordVerifiedVietQrPayment(tx, order, { transactionId, amount, currency });
  return { ...match, paymentStatus: paidOrder.paymentStatus, code: "PAID", status: 200, webhookEventIds };
}
