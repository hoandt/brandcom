import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { balanceHookAccountNumber } from "@/lib/casso-balance-hook-config";

export type BalanceHookWebhookType = "TRANSACTIONS" | "GRANT";

const maxBodyBytes = 64 * 1024;
const maxTimestampDriftMs = 5 * 60 * 1000;

export async function readBalanceHookBody(request: Request) {
  if (Number(request.headers.get("content-length")) > maxBodyBytes) return null;
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBufferLike>[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, bytes);
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export function verifyBalanceHookSignature(raw: Uint8Array, headers: Headers, secret: string, now = Date.now()) {
  const timestamp = headers.get("x-cas-timestamp") ?? "";
  if (!/^\d{13}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > maxTimestampDriftMs) return "INVALID_TIMESTAMP";

  const signature = headers.get("x-cas-signature") ?? "";
  if (!/^[a-f0-9]{128}$/i.test(signature)) return "INVALID_SIGNATURE";
  const expected = createHmac("sha512", secret).update(`${timestamp}.`).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex")) ? "VERIFIED" : "INVALID_SIGNATURE";
}

const envelope = z.object({
  grantId: z.string().regex(/^pg_[A-Za-z0-9_-]{1,125}$/),
  webhookCode: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/).refine((code) => code !== "TEST"),
  test: z.literal(false).optional(),
});
const amount = z.number().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);
const bankText = z.string().refine((value) => !value.includes("\0"));
const transactionSchema = envelope.extend({
  environment: z.string().max(40).regex(/^[\w-]+$/).transform((value) => value.toLowerCase()),
  webhookType: z.literal("TRANSACTIONS"),
  webhookCode: z.literal("DEFAULT_UPDATE"),
  error: z.null(),
  transaction: z.object({
    id: bankText.pipe(z.string().min(1).max(200)),
    transactionDate: z.string().date(),
    transactionDateTime: z.string().transform((value) => value.replace(" ", "T"))
      .pipe(z.string().datetime({ offset: true })).transform((value) => new Date(value)).pipe(z.date()),
    amount,
    description: bankText,
    accountNumber: z.string().regex(balanceHookAccountNumber),
    runningBalance: amount.nullish(),
    fiName: bankText.pipe(z.string().max(200)).nullish(),
    currency: z.string().trim().regex(/^[A-Za-z]{3}$/).transform((value) => value.toUpperCase()),
  }),
});
const grantSchema = envelope.extend({
  webhookType: z.literal("GRANT"),
  error: z.object({ errorMessage: bankText.optional() }).nullable(),
});
const testSchema = envelope.extend({
  environment: z.literal("test"),
  webhookType: z.enum(["TRANSACTIONS", "GRANT"]),
  webhookCode: z.literal("TEST"),
  error: z.null(),
  test: z.literal(true),
});
const webhookSchemas = {
  TRANSACTIONS: z.union([testSchema, transactionSchema]),
  GRANT: z.union([testSchema, grantSchema]),
};

export type BalanceHookWebhook = z.infer<typeof transactionSchema> | z.infer<typeof grantSchema>;
export type BalanceHookTransaction = z.infer<typeof transactionSchema>;

export function parseBalanceHookWebhook(raw: string, type: BalanceHookWebhookType): BalanceHookWebhook | z.infer<typeof testSchema> | null {
  try {
    const body: unknown = JSON.parse(raw);
    const payload = webhookSchemas[type].safeParse(body).data;
    return payload?.webhookType === type ? payload : null;
  } catch {
    return null;
  }
}
