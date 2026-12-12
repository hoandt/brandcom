import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { findBank } from "vietqr";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { dispatchPancakeAfterResponse, queuePancakeOrders } from "@/lib/pancake-orders";
import { dispatchOrderWebhooksAfterResponse, enqueueOrderWebhooks } from "@/lib/order-webhooks";
import { prisma } from "@/lib/prisma";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { getStoreSettings } from "@/lib/store-settings";
import { checkoutVietQrReferencePattern } from "@/lib/checkout-vietqr-reference";
import { getVietQrConfig, getVietQrOrderRecipient, getVietQrTransferContent, isVietQrPaymentMethod } from "@/lib/vietqr";

export const runtime = "nodejs";

const CALLBACK_TOLERANCE_SECONDS = 300;
const MAX_BODY_BYTES = 4096;
const BANKING_SOURCE = "banking-transfer";
const PAYMENT_EVENT = "payment.received";
const transactionIdSchema = z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9_.:/-]+$/);
const amountSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const orderReferenceSchema = z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);
const bankTimeSchema = z.string().datetime({ offset: true }).transform((value) => new Date(value))
  .refine((value) => Number.isFinite(value.getTime()));

const callbackSchema = z.object({
  transactionId: transactionIdSchema,
  orderNumber: orderReferenceSchema,
  amount: amountSchema,
  currency: z.literal("VND"),
}).strict();

const dispatcherSchema = z.object({
  provider: z.literal(BANKING_SOURCE),
  event_type: z.literal(PAYMENT_EVENT),
  test: z.boolean().optional(),
  shop_id: z.string().trim().min(1).max(80),
  external_order_id: transactionIdSchema.nullish(),
  data: z.object({
    amount: z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)]).pipe(amountSchema),
    bank_account: z.string().trim().min(1).max(80),
    bank_code: z.string().trim().min(1).max(80),
    content: z.string().trim().min(1).max(500),
    transaction_id: transactionIdSchema.nullish(),
    event_id: z.unknown(),
    message_id: z.unknown(),
    received_at: z.unknown(),
  }),
});

const failure = (code: string, status: number) => NextResponse.json({ success: false, code }, { status });

type Audit = Omit<Prisma.VietQrCallbackLogCreateInput, "outcome" | "httpStatus">;
type Verification = Pick<Prisma.VietQrCallbackLogCreateInput, "orderId" | "orderNumber" | "expectedAmount" | "paymentStatus"> & {
  code: string;
  status: number;
  webhookEventIds?: string[];
};
type ReportedRecipient = { shopAccount: string; accountNumber: string; bankCode: string };

async function recordVerification(db: Pick<Prisma.TransactionClient, "vietQrCallbackLog">, audit: Audit, result: Verification) {
  const { orderId, orderNumber, expectedAmount, paymentStatus, code, status } = result;
  await db.vietQrCallbackLog.create({
    data: { ...audit, orderId, orderNumber, expectedAmount, paymentStatus, outcome: code, httpStatus: status },
  });
}

function normalizeBankCode(code: string) {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

async function confirmPayment(
  tx: Prisma.TransactionClient,
  payment: z.infer<typeof callbackSchema>,
  store: { currency: string; orderPrefix: string },
  reportedRecipient?: ReportedRecipient,
): Promise<Verification> {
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
    // A checkout QR can be scanned before its order is saved.
    return checkoutVietQrReferencePattern.test(reference)
      ? { code: "PAYMENT_ORDER_PENDING", status: 503 }
      : { code: "ORDER_NOT_FOUND", status: 404 };
  }
  if (!isVietQrPaymentMethod(order.paymentMethod)) return { ...match, code: "WRONG_PAYMENT_METHOD", status: 409 };
  if (order.orderStatus === "CANCELLED" || order.orderStatus === DELETED_ORDER_STATUS || order.paymentStatus !== "PENDING") {
    return { ...match, code: "ORDER_REQUIRES_REVIEW", status: 409 };
  }
  if (!order.totalAmount.equals(amount)) return { ...match, code: "AMOUNT_MISMATCH", status: 422 };

  await tx.vietQrPaymentReceipt.create({ data: { transactionId, orderId: order.id, amount, currency } });
  const paidOrder = await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "PAID" } });
  await queuePancakeOrders(tx, [paidOrder.id]);
  const webhookEventIds = await enqueueOrderWebhooks(tx, paidOrder, { currency, previous: order });
  return { ...match, paymentStatus: paidOrder.paymentStatus, code: "PAID", status: 200, webhookEventIds };
}

async function readCallbackBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);

  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  const headers = request.headers;
  const dispatcher = headers.has("x-webhook-timestamp") || headers.has("x-webhook-signature");
  const secret = dispatcher ? process.env.VIETQR_DISPATCHER_SECRET : process.env.VIETQR_CALLBACK_SECRET;
  if (!secret) return failure("NOT_CONFIGURED", 503);

  const timestamp = headers.get(dispatcher ? "x-webhook-timestamp" : "x-auria-vietqr-timestamp") ?? "";
  const signature = headers.get(dispatcher ? "x-webhook-signature" : "x-auria-vietqr-signature") ?? "";
  const signaturePrefix = dispatcher ? `t=${timestamp},v1=` : "sha256=";
  const signatureHex = signature.startsWith(signaturePrefix) ? signature.slice(signaturePrefix.length) : "";
  if (!/^\d{10}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signatureHex) ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > CALLBACK_TOLERANCE_SECONDS) {
    return failure("INVALID_SIGNATURE", 401);
  }
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return failure("PAYLOAD_TOO_LARGE", 413);

  let body: Buffer | null;
  try {
    body = await readCallbackBody(request);
  } catch {
    return failure("INVALID_PAYLOAD", 400);
  }
  if (!body) return failure("PAYLOAD_TOO_LARGE", 413);

  const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest();
  const received = Buffer.from(signatureHex, "hex");
  if (!timingSafeEqual(expected, received)) return failure("INVALID_SIGNATURE", 401);

  const deliveryKey = headers.get("idempotency-key") ?? "";
  const rawBody = body.toString("utf8");
  const audit: Audit = {
    source: dispatcher ? BANKING_SOURCE : "direct",
    payloadHash: createHash("sha256").update(body).digest("hex"),
    payload: rawBody,
    deliveryKey: dispatcher && /^(?:dispatch|test):[0-9a-f-]{36}:(?:[0-9a-f]{64}|test-[0-9a-f-]{36})$/i.test(deliveryKey)
      ? deliveryKey : undefined,
  };

  async function finish(code: string, status: number) {
    await recordVerification(prisma, audit, { code, status });
    return status === 200 ? NextResponse.json({ success: true, code }) : failure(code, status);
  }

  try {
    let payload: unknown;
    let reportedRecipient: ReportedRecipient | undefined;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return await finish("INVALID_PAYLOAD", 400);
    }

    if (dispatcher) {
      const event = dispatcherSchema.safeParse(payload);
      if (!event.success) return await finish("INVALID_PAYLOAD", 422);
      const { data, shop_id: shopAccount, external_order_id: externalId, test } = event.data;
      const transactionId = data.transaction_id ?? externalId ?? undefined;
      const reportedBank = normalizeBankCode(data.bank_code);
      const references = new Set([...data.content.matchAll(/(?<![A-Z0-9])QR[A-F0-9]{23}(?![A-Z0-9])/gi)]
        .map(([reference]) => reference.toUpperCase()));
      const orderNumber = references.size > 1 ? undefined
        : orderReferenceSchema.safeParse(references.values().next().value ?? data.content).data;
      Object.assign(audit, {
        test: test === true,
        transactionId,
        orderReference: orderNumber,
        amount: data.amount,
        currency: "VND",
        bankCode: /^[A-Z0-9]{1,24}$/.test(reportedBank) ? reportedBank : undefined,
        accountLastFour: /^[A-Za-z0-9]{5,25}$/.test(data.bank_account) ? data.bank_account.slice(-4) : undefined,
        eventId: transactionIdSchema.safeParse(data.event_id).data,
        messageId: transactionIdSchema.safeParse(data.message_id).data,
        bankReceivedAt: bankTimeSchema.safeParse(data.received_at).data,
      });
      if (!transactionId || headers.get("x-webhook-source") !== BANKING_SOURCE ||
          headers.get("x-webhook-event") !== PAYMENT_EVENT) return await finish("INVALID_PAYLOAD", 422);
      if (test) return await finish("TEST_ACCEPTED", 200);

      if (references.size > 1) return await finish("AMBIGUOUS_ORDER_REFERENCE", 422);
      if (!orderNumber) return await finish("INVALID_PAYLOAD", 422);
      reportedRecipient = { shopAccount, accountNumber: data.bank_account, bankCode: reportedBank };
      payload = { transactionId, orderNumber, amount: data.amount, currency: "VND" };
    }

    const parsed = callbackSchema.safeParse(payload);
    if (!parsed.success) return await finish("INVALID_PAYLOAD", 422);
    const { orderNumber, ...payment } = parsed.data;
    Object.assign(audit, { ...payment, orderReference: orderNumber });
    const store = await getStoreSettings();
    const result = await prisma.$transaction(async (tx) => {
      const verification = await confirmPayment(tx, parsed.data, store, reportedRecipient);
      await recordVerification(tx, audit, verification);
      return verification;
    });

    if (result.status !== 200) return failure(result.code, result.status);
    dispatchOrderWebhooksAfterResponse(result.webhookEventIds ?? []);
    if (result.code === "PAID" && result.orderId) dispatchPancakeAfterResponse([result.orderId]);
    return NextResponse.json({ success: true, code: result.code, orderNumber: result.orderNumber, paymentStatus: result.paymentStatus });
  } catch (error) {
    const prismaCode = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined;
    const result = prismaCode === "P2002" ? { code: "TRANSACTION_CONFLICT", status: 409 }
      : prismaCode === "P2021" || prismaCode === "P2034" ? { code: "PAYMENT_TEMPORARILY_UNAVAILABLE", status: 503 }
      : { code: "PAYMENT_CONFIRMATION_FAILED", status: 500 };
    try {
      await recordVerification(prisma, audit, result);
    } catch {
      console.error("[VIETQR_CALLBACK] Reconciliation record could not be saved");
      return failure("PAYMENT_TEMPORARILY_UNAVAILABLE", 503);
    }
    return failure(result.code, result.status);
  }
}
