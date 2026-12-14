import { after, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { pruneBalanceHookLogs, recordBalanceHookWebhook } from "@/lib/casso-balance-hook-db";
import {
  parseBalanceHookWebhook, readBalanceHookBody, verifyBalanceHookSignature, type BalanceHookWebhookType,
} from "@/lib/casso-balance-webhook";
import { onBalanceChanged } from "@/lib/casso-order-reconciliation";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";

export async function handleBalanceHookWebhook(request: Request, type: BalanceHookWebhookType) {
  const receivedAt = new Date();
  const secret = type === "TRANSACTIONS"
    ? process.env.CASSO_WEBHOOK_SECRET_TRANSACTIONS?.trim()
    : process.env.CASSO_WEBHOOK_SECRET_GRANT?.trim();
  const failure = (status: number, error: string) => NextResponse.json({ error }, { status, headers: noStoreHeaders });
  const received = () => NextResponse.json({ received: true }, { headers: noStoreHeaders });

  if (!secret) {
    console.warn("[CASSO_BALANCE_HOOK] Thiếu signing secret", type);
    return failure(503, "Thiếu signing secret");
  }

  function logDelivery(data: Omit<Prisma.CassoWebhookLogCreateInput, "receivedAt" | "type">) {
    after(async () => {
      try {
        await prisma.cassoWebhookLog.create({ data: { receivedAt, type, ...data } });
      } catch {
        console.error("[CASSO_BALANCE_HOOK] Không ghi được nhật ký webhook");
      }
      await pruneBalanceHookLogs();
    });
  }

  function reject(statusCode: number, code: string, message: string, signatureOk = false) {
    logDelivery({ code, signatureOk, statusCode });
    return failure(statusCode, message);
  }

  let raw: Buffer | null;
  try {
    raw = await readBalanceHookBody(request);
  } catch {
    return reject(400, "INVALID_BODY", "Không đọc được nội dung webhook");
  }
  if (!raw) return reject(413, "PAYLOAD_TOO_LARGE", "Nội dung webhook quá lớn");

  const signature = verifyBalanceHookSignature(raw, request.headers, secret, receivedAt.getTime());
  if (signature === "INVALID_TIMESTAMP") return reject(400, signature, "Thời gian webhook không hợp lệ");
  if (signature === "INVALID_SIGNATURE") return reject(401, signature, "Chữ ký webhook không hợp lệ");

  let body: string;
  try {
    body = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
  } catch {
    return reject(400, "INVALID_ENCODING", "Nội dung webhook không phải UTF-8 hợp lệ", true);
  }
  const payload = parseBalanceHookWebhook(body, type);
  if (!payload) return reject(400, "INVALID_PAYLOAD", "Dữ liệu webhook không hợp lệ", true);

  if (payload.test === true) {
    logDelivery({ code: payload.webhookCode, grantId: payload.grantId, signatureOk: true, statusCode: 200, rawBody: body });
    return received();
  }

  try {
    const event = await recordBalanceHookWebhook(payload, body, receivedAt);
    after(async () => {
      if (event) {
        try {
          await onBalanceChanged(event);
        } catch {
          console.error("[CASSO_BALANCE_HOOK] Could not reconcile casso.balance_changed");
        }
      }
      await pruneBalanceHookLogs();
    });
    return received();
  } catch {
    console.error("[CASSO_BALANCE_HOOK] Không lưu được webhook", type);
    return failure(503, "Chưa lưu được webhook");
  }
}
