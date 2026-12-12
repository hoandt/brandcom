import { createHash } from "node:crypto";
import { z } from "zod";
import { cassoAccountNumber } from "@/lib/casso-transactions-config";
import { getCheckoutVietQrReferences } from "@/lib/checkout-vietqr-reference";
import type { CassoBankAccount, CassoTransaction } from "@/lib/casso-transactions";

type RecordData = Record<string, unknown>;
type StatementRow = Omit<CassoTransaction, "id"> & { fingerprint: string; raw: string };
const recordSchema = z.record(z.string(), z.unknown());
const statementSchema = z.object({ transactions: z.array(recordSchema) }).passthrough();

function record(value: unknown): RecordData {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as RecordData : {};
}

function text(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function readAccount(value: RecordData): CassoBankAccount | undefined {
  const identifier = value.accountNumber ?? value.account_number;
  const number = cassoAccountNumber.safeParse(typeof identifier === "number" && Number.isSafeInteger(identifier) ? String(identifier) : identifier);
  if (!number.success) return;
  return {
    accountNumber: number.data,
    label: text(value.accountName, value.account_name) ?? undefined,
    bankName: text(value.bankName, value.bank_name) ?? undefined,
  };
}

// Standardize JSON key order so an upstream field ordering change does not
// duplicate a record that did not come with a stable transaction ID.
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const fields = record(value);
    return `{${Object.keys(fields).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(fields[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function bookedAt(entry: RecordData) {
  const value = text(entry.transactionDateTime, entry.transactionDate);
  // Dates from Vietnamese banks without an offset are local banking time.
  if (!value || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/.test(value)) return value;
  const dateTime = value.replace(" ", "T");
  const date = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(dateTime) ? dateTime : `${dateTime}+07:00`);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

export function readCassoStatement(payload: unknown) {
  const data = statementSchema.parse(payload);
  const accounts = new Map<string, CassoBankAccount>();
  const currencies = new Map<string, string>();
  function addAccount(value: CassoBankAccount | undefined) {
    if (value) {
      const old = accounts.get(value.accountNumber);
      accounts.set(value.accountNumber, {
        accountNumber: value.accountNumber,
        label: value.label ?? old?.label,
        bankName: value.bankName ?? old?.bankName,
      });
    }
    return value?.accountNumber ?? null;
  }

  const metadata = Array.isArray(data.accounts) ? data.accounts : Array.isArray(data.bankAccounts) ? data.bankAccounts : [];
  for (const item of metadata) {
    const account = record(item);
    const accountNumber = addAccount(readAccount(account));
    const currency = text(account.currency);
    if (accountNumber && currency) currencies.set(accountNumber, currency);
  }
  const statementAccount = addAccount(readAccount(data));

  const transactions: StatementRow[] = data.transactions.map((entry) => {
    const accountNumber = addAccount(readAccount(entry) ?? readAccount(record(entry.account)) ?? readAccount(record(entry.bankAccount))) ?? statementAccount;
    const identifier = text(entry.transactionId, entry.transaction_id, entry.id, entry.transId);
    const raw = canonicalJson(entry);
    const fingerprint = identifier === null
      ? createHash("sha256").update(raw).digest("hex")
      : `id:${identifier}`;
    const amountObject = record(entry.amount);
    const amount = text(entry.amount, amountObject.amount, amountObject.value);
    const direction = entry.direction === "credit" || entry.direction === "debit" ? entry.direction : null;
    return {
      accountNumber, fingerprint, raw, amount, direction,
      bookedAt: bookedAt(entry),
      currency: text(entry.currency, amountObject.currency, accountNumber && currencies.get(accountNumber)),
      description: text(entry.description, entry.content),
      reference: text(entry.reference, identifier),
    };
  });

  return { accounts: [...accounts.values()], transactions };
}

export type CassoStatement = ReturnType<typeof readCassoStatement>;

export function getCassoTransferMemo(description: string | null): string | null {
  if (!description) return null;
  const references = getCheckoutVietQrReferences(description);
  if (references.size === 1) return references.values().next().value ?? null;

  const memo = description.trim().toUpperCase();
  return references.size === 0 && /^[A-Z0-9]{1,50}$/.test(memo) ? memo : null;
}

export function matchesCassoTransfer(
  transaction: Pick<CassoTransaction, "accountNumber" | "amount" | "currency" | "description"> & { direction: string | null },
  payment: { recipient: { accountNumber: string; transferContent: string }; amount: number },
) {
  const amount = transaction.amount?.trim() ?? "";
  return transaction.accountNumber === payment.recipient.accountNumber &&
    transaction.currency?.trim().toUpperCase() === "VND" && transaction.direction?.toLowerCase() !== "debit" &&
    /^\+?\d+(?:\.0+)?$/.test(amount) && Number(amount) === payment.amount && payment.amount > 0 &&
    getCassoTransferMemo(transaction.description) === payment.recipient.transferContent.toUpperCase();
}
