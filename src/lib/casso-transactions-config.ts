import { z } from "zod";
import { usesSharedBalanceHookDirectory } from "@/lib/casso-balance-hook-config";
import type { CassoBankAccount, CassoConnection } from "@/lib/casso-transactions";

export const cassoConnectionId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const cassoAccountNumber = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9.-]{0,79}$/);

const account = z.union([
  cassoAccountNumber.transform((accountNumber) => ({ accountNumber })),
  z.object({ accountNumber: cassoAccountNumber, label: z.string().optional(), bankName: z.string().optional() }),
]);
const connection = z.object({
  connectionId: cassoConnectionId.optional(),
  id: cassoConnectionId.optional(),
  account_id: cassoConnectionId.optional(),
  accountId: cassoConnectionId.optional(),
  label: z.string().optional(),
  accounts: z.array(account).optional(),
  account_numbers: z.array(account).optional(),
  accountNumber: cassoAccountNumber.optional(),
  bankName: z.string().optional(),
}).transform((value, context): CassoConnection => {
  const id = value.connectionId ?? value.account_id ?? value.accountId ?? value.id;
  if (!id) {
    context.addIssue({ code: "custom", message: "Missing Casso connection ID" });
    return z.NEVER;
  }
  const accounts: CassoBankAccount[] = [...(value.accounts ?? []), ...(value.account_numbers ?? [])];
  if (value.accountNumber) accounts.push({ accountNumber: value.accountNumber, bankName: value.bankName });
  return { id, label: value.label, accounts };
});

// CASSO_ACCOUNTS is a JSON array of connections. CASSO_ACCOUNTS_ID accepts a
// single ID, a JSON array of IDs, or IDs separated by commas or whitespace.
export function configuredCassoConnections(env: Record<string, string | undefined> = process.env): CassoConnection[] {
  const shared = !usesSharedBalanceHookDirectory(env);
  const rawIds = (env.CASSO_TRANSACTIONS_ACCOUNTS_ID?.trim() || (shared ? env.CASSO_ACCOUNTS_ID?.trim() : undefined));
  const ids = rawIds ? z.array(cassoConnectionId).parse(rawIds.startsWith("[") ? JSON.parse(rawIds) : rawIds.split(/[\s,]+/).filter(Boolean)) : [];
  const metadata = (env.CASSO_TRANSACTIONS_ACCOUNTS?.trim() || (shared ? env.CASSO_ACCOUNTS?.trim() : undefined));
  const entries = metadata ? z.array(z.union([
    connection,
    cassoConnectionId.transform((id): CassoConnection => ({ id, accounts: [] })),
  ])).parse(JSON.parse(metadata)) : [];
  const connections = new Map(ids.map((id) => [id, { id, accounts: [] } as CassoConnection]));
  for (const entry of entries) {
    const previous = connections.get(entry.id);
    const accounts = new Map<string, CassoBankAccount>(previous?.accounts.map((item) => [item.accountNumber, item]));
    for (const item of entry.accounts) accounts.set(item.accountNumber, { ...accounts.get(item.accountNumber), ...item });
    connections.set(entry.id, { id: entry.id, label: entry.label ?? previous?.label, accounts: [...accounts.values()] });
  }
  return [...connections.values()];
}
