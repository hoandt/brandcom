import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFinanceApi } from "@/lib/finance-access";
import { dispatchCassoPayments, reconcileImportedCassoStatement } from "@/lib/casso-order-reconciliation";
import { cassoConnectionId, configuredCassoConnections } from "@/lib/casso-transactions-config";
import { CassoTransactionsError, createCassoTransactionsClient } from "@/lib/casso-transactions-client";
import { checkCassoStatementStore, listCassoConnections, readCassoTransactions, saveCassoStatement } from "@/lib/casso-transactions-db";
import { cassoDateLimits, type CassoPullResult } from "@/lib/casso-transactions";
import { noStoreHeaders } from "@/lib/storefront-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  connectionId: cassoConnectionId.optional(),
  account: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  page: z.coerce.number().int().min(0).max(Math.floor(Number.MAX_SAFE_INTEGER / 50)).default(0),
});
const pullSchema = z.strictObject({
  connectionId: cassoConnectionId,
  fromDate: z.string().date(),
  toDate: z.string().date(),
});

function json(data: object, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(data, { status, headers: { ...noStoreHeaders, ...headers } });
}

export async function GET(request: Request) {
  const denial = await requireFinanceApi();
  if (denial) return denial;

  const url = new URL(request.url);
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return json({ error: "invalidSelection" }, 400);

  try {
    const connections = configuredCassoConnections();
    const { connectionId, account, page } = parsed.data;
    if (!connectionId) {
      return json({ connections: await listCassoConnections(connections) });
    }
    const connection = connections.find(({ id }) => id === connectionId);
    if (!connection) return json({ error: "invalidSelection" }, 404);
    const selected = account ? (await listCassoConnections([connection]))[0].accounts.find(({ key }) => key === account) : undefined;
    if (account && !selected) return json({ error: "invalidSelection" }, 404);
    return json(await readCassoTransactions(connectionId, selected?.accountNumber, page));
  } catch {
    return json({ error: "loadFailed" }, 503);
  }
}

let client: ReturnType<typeof createCassoTransactionsClient> | undefined;
const inFlight = new Map<string, { range: string; result: Promise<CassoPullResult> }>();
const blockedUntil = new Map<string, number>();

export async function POST(request: Request) {
  const denial = await requireFinanceApi();
  if (denial) return denial;

  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json"
    || request.headers.get("sec-fetch-site") === "cross-site") {
    return json({ error: "invalidSelection" }, 400);
  }
  const parsed = pullSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "invalidDates" }, 400);
  const { connectionId, fromDate, toDate } = parsed.data;
  const { today, earliest } = cassoDateLimits();
  if (fromDate > toDate || fromDate < earliest || toDate > today) return json({ error: "invalidDates" }, 400);

  try {
    if (!configuredCassoConnections().some(({ id }) => id === connectionId)) return json({ error: "invalidSelection" }, 404);
    const retryAfter = Math.ceil(((blockedUntil.get(connectionId) ?? 0) - Date.now()) / 1000);
    if (retryAfter > 0) return json({ error: "rateLimited", retryAfter }, 429, { "Retry-After": String(retryAfter) });

    const range = `${fromDate}:${toDate}`;
    const pending = inFlight.get(connectionId);
    if (pending) {
      if (pending.range !== range) return json({ error: "alreadyFetching" }, 409);
      return json(await pending.result);
    }

    const appId = process.env.CASSO_TRANSACTIONS_APP_ID?.trim();
    const appSecret = process.env.CASSO_TRANSACTIONS_APP_SECRET?.trim();
    if (!appId || !appSecret) return json({ error: "notConfigured" }, 503);
    const casso = (client ??= createCassoTransactionsClient({ appId, appSecret }));
    // Verify the database is reachable before making a metered request.
    const result = checkCassoStatementStore(connectionId)
      .then(() => casso.fetchStatement(connectionId, fromDate, toDate))
      .then(async (statement) => {
        const saved = await saveCassoStatement(connectionId, statement);
        try {
          dispatchCassoPayments(await reconcileImportedCassoStatement(connectionId, statement));
        } catch {
          console.error("[CASSO_RECONCILIATION] Statement saved, but payment reconciliation could not finish");
        }
        return saved;
      })
      .catch((error: unknown) => {
        if (error instanceof CassoTransactionsError && error.retryAfter) {
          blockedUntil.set(connectionId, Date.now() + error.retryAfter * 1000);
        }
        throw error;
      })
      .finally(() => inFlight.delete(connectionId));
    inFlight.set(connectionId, { range, result });
    return json(await result);
  } catch (error) {
    if (error instanceof CassoTransactionsError) {
      return json({ error: error.code, retryAfter: error.retryAfter }, error.status,
        error.retryAfter ? { "Retry-After": String(error.retryAfter) } : undefined);
    }
    return json({ error: "saveFailed" }, 503);
  }
}
