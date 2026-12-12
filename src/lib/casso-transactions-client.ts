import { z } from "zod";
import { readCassoStatement } from "@/lib/casso-statement-data";

const baseUrl = "https://openapi.casso.vn";
const tokenResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  exp: z.coerce.number().int().positive().optional(),
});
const grantResponse = z.object({
  results: z.array(z.object({ account_id: z.string(), ok: z.boolean(), access_token: z.string().min(1).optional() })),
});

export class CassoTransactionsError extends Error {
  constructor(readonly code: string, readonly status: number, readonly retryAfter?: number) {
    super(code);
  }
}

async function requestError(response: Response) {
  await response.body?.cancel().catch(() => undefined);
  if (response.status === 429) {
    const header = response.headers.get("Retry-After");
    const seconds = header && /^\d+$/.test(header) ? Number(header) : header ? Math.ceil((Date.parse(header) - Date.now()) / 1000) : 60;
    return new CassoTransactionsError("rateLimited", 429, Number.isFinite(seconds) ? Math.max(1, seconds) : 60);
  }
  if (response.status === 401 || response.status === 403) return new CassoTransactionsError("accessDenied", 403);
  return new CassoTransactionsError("providerUnavailable", 502);
}

export function createCassoTransactionsClient(config: { appId: string; appSecret: string }, fetcher = fetch) {
  let token: { value: string; expiresAt: number } | undefined;
  let tokenRequest: Promise<string> | undefined;
  const grants = new Map<string, string>();

  async function request(path: string, init: RequestInit) {
    try {
      return await fetcher(new URL(path, baseUrl), {
        ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(init.method === "POST" ? 12_000 : 60_000),
      });
    } catch {
      throw new CassoTransactionsError("providerUnavailable", 502);
    }
  }

  async function acquireToken() {
    const response = await request("/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app_id: config.appId, app_secret: config.appSecret }),
    });
    if (!response.ok) throw await requestError(response);
    const parsed = tokenResponse.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new CassoTransactionsError("providerUnavailable", 502);
    const data = parsed.data;
    token = { value: data.access_token, expiresAt: Math.min(Date.now() + data.expires_in * 1000, (data.exp ?? Infinity) * 1000) };
    return token.value;
  }

  function getToken() {
    if (token && token.expiresAt - Date.now() >= 60_000) return Promise.resolve(token.value);
    tokenRequest ??= acquireToken().finally(() => { tokenRequest = undefined; });
    return tokenRequest;
  }

  function claim(connectionId: string, jwt: string) {
    return request("/transactions/v1/grant/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
      body: JSON.stringify({ account_ids: [connectionId] }),
    });
  }

  async function fetchStatement(connectionId: string, fromDate: string, toDate: string) {
    let jwt = await getToken();
    let grant = grants.get(connectionId);
    if (!grant) {
      let response = await claim(connectionId, jwt);
      if (response.status === 401) {
        await response.body?.cancel().catch(() => undefined);
        if (token?.value === jwt) token = undefined;
        jwt = await getToken();
        response = await claim(connectionId, jwt);
      }
      if (!response.ok) throw await requestError(response);
      const parsed = grantResponse.safeParse(await response.json().catch(() => null));
      if (!parsed.success) throw new CassoTransactionsError("providerUnavailable", 502);
      const match = parsed.data.results.find((entry) => entry.account_id === connectionId && entry.ok);
      grant = match?.access_token;
      if (!grant) throw new CassoTransactionsError("accessDenied", 403);
      grants.set(connectionId, grant);
    }

    // This is the metered request. One explicit pull makes one attempt for
    // the connection, including when the bank returns several accounts.
    const params = new URLSearchParams({ fromDate, toDate });
    const response = await request(`/transactions/v1/transactions?${params}`, {
      headers: { Authorization: `Bearer ${jwt}`, "x-cas-authorization": grant },
    });
    if (response.status === 401 || response.status === 403) {
      if (token?.value === jwt) token = undefined;
      grants.delete(connectionId);
    }
    if (!response.ok) throw await requestError(response);
    try {
      return readCassoStatement(await response.json());
    } catch {
      throw new CassoTransactionsError("invalidStatement", 502);
    }
  }

  return { fetchStatement };
}
