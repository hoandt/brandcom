import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { CassoStatement } from "@/lib/casso-statement-data";
import type { CassoBankAccount, CassoConnection, CassoPullResult, CassoSavedConnection, CassoTransactionPage } from "@/lib/casso-transactions";

const pageSize = 50;

export async function listCassoConnections(connections: CassoConnection[]): Promise<CassoSavedConnection[]> {
  if (!connections.length) return [];
  const ids = connections.map(({ id }) => id);
  const [savedAccounts, syncs] = await Promise.all([
    prisma.cassoStatementAccount.findMany({
      where: { connectionId: { in: ids } },
      orderBy: { accountNumber: "asc" },
    }),
    prisma.cassoStatementSync.findMany({ where: { connectionId: { in: ids } } }),
  ]);
  const byConnection = new Map(ids.map((id) => [id, new Map<string, CassoBankAccount>()]));
  for (const { connectionId, accountNumber, label, bankName } of savedAccounts) {
    byConnection.get(connectionId)?.set(accountNumber, { accountNumber, label: label ?? undefined, bankName: bankName ?? undefined });
  }
  const lastFetched = new Map(syncs.map(({ connectionId, fetchedAt }) => [connectionId, fetchedAt.toISOString()]));
  return connections.map((connection) => {
    const accounts = byConnection.get(connection.id)!;
    for (const account of connection.accounts) {
      const saved = accounts.get(account.accountNumber);
      accounts.set(account.accountNumber, {
        ...account, label: account.label ?? saved?.label, bankName: account.bankName ?? saved?.bankName,
      });
    }
    return {
      ...connection,
      // Filter keys keep account numbers out of request URLs.
      accounts: [...accounts.values()].map((account) => ({
        ...account,
        key: createHash("sha256").update(connection.id).update(":").update(account.accountNumber).digest("base64url"),
      })),
      lastFetchedAt: lastFetched.get(connection.id) ?? null,
    };
  });
}

export async function readCassoTransactions(connectionId: string, accountNumber: string | undefined, page: number): Promise<CassoTransactionPage> {
  const rows = await prisma.cassoStatementTransaction.findMany({
    where: { connectionId, accountNumber },
    orderBy: [{ bookedAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    select: { id: true, accountNumber: true, bookedAt: true, description: true, reference: true, amount: true, currency: true, direction: true },
    skip: page * pageSize,
    take: pageSize + 1,
  });
  return {
    transactions: rows.slice(0, pageSize).map(({ accountNumber, direction, ...row }) => ({
      ...row,
      accountNumber: accountNumber || null,
      direction: direction === "credit" || direction === "debit" ? direction : null,
    })),
    hasNextPage: rows.length > pageSize,
  };
}

export function checkCassoStatementStore(connectionId: string) {
  return prisma.cassoStatementSync.findUnique({ where: { connectionId }, select: { connectionId: true } });
}

export async function saveCassoStatement(connectionId: string, statement: CassoStatement): Promise<CassoPullResult> {
  return prisma.$transaction(async (tx) => {
    const fetchedAt = new Date();
    // Concurrent pulls for this connection acquire the same row lock before writing.
    await tx.cassoStatementSync.upsert({
      where: { connectionId },
      create: { connectionId, fetchedAt },
      update: { fetchedAt },
    });
    for (const { accountNumber, label, bankName } of statement.accounts) {
      await tx.cassoStatementAccount.upsert({
        where: { connectionId_accountNumber: { connectionId, accountNumber } },
        create: { connectionId, accountNumber, label, bankName },
        update: { accountNumber, label, bankName },
      });
    }

    let added = 0;
    for (let offset = 0; offset < statement.transactions.length; offset += 1_000) {
      const result = await tx.cassoStatementTransaction.createMany({
        data: statement.transactions.slice(offset, offset + 1_000).map(({ accountNumber, ...row }) => ({
          ...row, connectionId, accountNumber: accountNumber ?? "",
        })),
        skipDuplicates: true,
      });
      added += result.count;
    }
    return { received: statement.transactions.length, added };
  });
}
