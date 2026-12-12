import { createHash } from "node:crypto";
import type { Order } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/lib/store-settings";
import { getVietQrOrderPayment } from "@/lib/vietqr";
import { bankingTransferSchema, bankingTransferSource, getBankingTransferReference, normalizeBankCode } from "@/lib/vietqr-banking-transfer";
import { confirmVietQrPayment, recordVietQrVerification } from "@/lib/vietqr-payment-confirmation";

export async function reconcileSavedBankEmail(order: Pick<Order, "id" | "orderNumber" | "totalAmount" | "vietQrPayment">) {
  const payment = getVietQrOrderPayment(order);
  if (!payment) return null;
  const { transferContent } = payment.recipient;

  // These outcomes are only recorded after the signed bank delivery has passed validation.
  const deliveries = await prisma.vietQrCallbackLog.findMany({
    where: {
      source: bankingTransferSource,
      test: false,
      orderReference: { equals: transferContent, mode: "insensitive" },
      currency: "VND",
      amount: order.totalAmount,
      payload: { not: null },
      OR: [
        { outcome: "PAYMENT_ORDER_PENDING", httpStatus: 503 },
        { outcome: "ORDER_NOT_FOUND", httpStatus: 404 },
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      payload: true, payloadHash: true, transactionId: true, eventId: true, messageId: true,
      bankCode: true, accountLastFour: true, bankReceivedAt: true,
    },
  });

  for (const { payload, ...audit } of deliveries) {
    if (!payload || createHash("sha256").update(payload).digest("hex") !== audit.payloadHash) continue;
    let body: unknown;
    try {
      body = JSON.parse(payload);
    } catch {
      continue;
    }
    const event = bankingTransferSchema.safeParse(body);
    if (!event.success || event.data.test) continue;
    const { data, external_order_id, shop_id } = event.data;
    const transactionId = data.transaction_id ?? external_order_id;
    const { reference } = getBankingTransferReference(data.content);
    if (!transactionId || transactionId !== audit.transactionId || reference?.toUpperCase() !== transferContent.toUpperCase()) continue;

    const store = await getStoreSettings();
    const result = await prisma.$transaction(async (tx) => {
      const confirmation = await confirmVietQrPayment(tx,
        { orderNumber: order.orderNumber, transactionId, amount: data.amount, currency: "VND" }, store,
        { shopAccount: shop_id, accountNumber: data.bank_account, bankCode: normalizeBankCode(data.bank_code) },
        { id: order.id, transferContent },
      );
      if (confirmation.code === "PAID") {
        await recordVietQrVerification(tx, {
          ...audit, source: bankingTransferSource, orderReference: reference, amount: data.amount, currency: "VND",
        }, confirmation);
      }
      return confirmation;
    });
    if (result.status === 200 && result.paymentStatus === "PAID") return result;
  }
  return null;
}
