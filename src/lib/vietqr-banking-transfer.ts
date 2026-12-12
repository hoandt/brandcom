import { z } from "zod";
import { getCheckoutVietQrReferences } from "@/lib/checkout-vietqr-reference";

export const bankingTransferSource = "banking-transfer";
export const bankingTransferEvent = "payment.received";
export const transactionIdSchema = z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9_.:/-]+$/);
export const amountSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const orderReferenceSchema = z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);
export const bankTimeSchema = z.string().datetime({ offset: true }).transform((value) => new Date(value))
  .refine((value) => Number.isFinite(value.getTime()));

export const bankingTransferSchema = z.object({
  provider: z.literal(bankingTransferSource),
  event_type: z.literal(bankingTransferEvent),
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

export function normalizeBankCode(code: string) {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function getBankingTransferReference(content: string) {
  const references = getCheckoutVietQrReferences(content);
  const ambiguous = references.size > 1;
  const reference = ambiguous ? undefined : orderReferenceSchema.safeParse(references.values().next().value ?? content).data;
  return { ambiguous, reference };
}
