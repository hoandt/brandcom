export type CassoBankAccount = {
  accountNumber: string;
  label?: string;
  bankName?: string;
};

export type CassoConnection = {
  id: string;
  label?: string;
  accounts: CassoBankAccount[];
};

export type CassoSavedConnection = Omit<CassoConnection, "accounts"> & {
  accounts: (CassoBankAccount & { key: string })[];
  lastFetchedAt: string | null;
};

export type CassoTransaction = {
  id: number;
  accountNumber: string | null;
  bookedAt: string | null;
  description: string | null;
  reference: string | null;
  amount: string | null;
  currency: string | null;
  direction: "credit" | "debit" | null;
};

export type CassoTransactionPage = { transactions: CassoTransaction[]; hasNextPage: boolean };
export type CassoPullResult = { received: number; added: number };

export const cassoTimeZone = "Asia/Ho_Chi_Minh";

export function cassoDateLimits(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: cassoTimeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const year = parts.find(({ type }) => type === "year")!.value;
  const month = parts.find(({ type }) => type === "month")!.value;
  const day = parts.find(({ type }) => type === "day")!.value;
  const today = `${year}-${month}-${day}`;
  const lastYear = Number(year) - 1;
  const endOfMonth = new Date(Date.UTC(lastYear, Number(month), 0)).getUTCDate();
  const earliest = new Date(Date.UTC(lastYear, Number(month) - 1, Math.min(Number(day), endOfMonth)));
  const lastWeek = new Date(`${today}T00:00:00Z`);
  lastWeek.setUTCDate(lastWeek.getUTCDate() - 6);
  return { today, earliest: earliest.toISOString().slice(0, 10), lastWeek: lastWeek.toISOString().slice(0, 10) };
}
