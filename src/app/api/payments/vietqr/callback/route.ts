import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { dispatchPancakeAfterResponse } from "@/lib/pancake-orders";
import { dispatchOrderWebhooksAfterResponse } from "@/lib/order-webhooks";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/lib/store-settings";
import {
  amountSchema,
  bankingTransferEvent,
  bankingTransferSchema,
  bankingTransferSource,
  bankTimeSchema,
  getBankingTransferReference,
  normalizeBankCode,
  orderReferenceSchema,
  transactionIdSchema,
} from "@/lib/vietqr-banking-transfer";
import { confirmVietQrPayment, recordVietQrVerification, type ReportedRecipient, type VietQrAudit } from "@/lib/vietqr-payment-confirmation";

export const runtime = "nodejs";

const CALLBACK_TOLERANCE_SECONDS = 300;
const MAX_BODY_BYTES = 4096;
const callbackSchema = z.object({
  transactionId: transactionIdSchema,
  orderNumber: orderReferenceSchema,
  amount: amountSchema,
  currency: z.literal("VND"),
}).strict();

const failure = (code: string, status: number) => NextResponse.json({ success: false, code }, { status });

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
  const audit: VietQrAudit = {
    source: dispatcher ? bankingTransferSource : "direct",
    payloadHash: createHash("sha256").update(body).digest("hex"),
    payload: rawBody,
    deliveryKey: dispatcher && /^(?:dispatch|test):[0-9a-f-]{36}:(?:[0-9a-f]{64}|test-[0-9a-f-]{36})$/i.test(deliveryKey)
      ? deliveryKey : undefined,
  };

  async function finish(code: string, status: number) {
    await recordVietQrVerification(prisma, audit, { code, status });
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
      const event = bankingTransferSchema.safeParse(payload);
      if (!event.success) return await finish("INVALID_PAYLOAD", 422);
      const { data, shop_id: shopAccount, external_order_id: externalId, test } = event.data;
      const transactionId = data.transaction_id ?? externalId ?? undefined;
      const reportedBank = normalizeBankCode(data.bank_code);
      const { ambiguous, reference: orderNumber } = getBankingTransferReference(data.content);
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
      if (!transactionId || headers.get("x-webhook-source") !== bankingTransferSource ||
          headers.get("x-webhook-event") !== bankingTransferEvent) return await finish("INVALID_PAYLOAD", 422);
      if (test) return await finish("TEST_ACCEPTED", 200);

      if (ambiguous) return await finish("AMBIGUOUS_ORDER_REFERENCE", 422);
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
      const verification = await confirmVietQrPayment(tx, parsed.data, store, reportedRecipient);
      await recordVietQrVerification(tx, audit, verification);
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
      await recordVietQrVerification(prisma, audit, result);
    } catch {
      console.error("[VIETQR_CALLBACK] Reconciliation record could not be saved");
      return failure("PAYMENT_TEMPORARILY_UNAVAILABLE", 503);
    }
    return failure(result.code, result.status);
  }
}
