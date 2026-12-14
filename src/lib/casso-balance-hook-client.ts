import { z } from "zod";
import { readBalanceHookDirectory } from "@/lib/casso-balance-hook-config";

const defaultBaseUrl = "https://openapi.casso.vn";
const tokenResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  exp: z.coerce.number().int().positive().optional(),
});
const grantResponse = z.object({
  results: z.array(z.object({
    account_id: z.string(),
    ok: z.boolean(),
    grant_id: z.string().regex(/^pg_[A-Za-z0-9_-]{1,125}$/).optional(),
    access_token: z.string().startsWith("pt_").min(4).optional(),
    error: z.unknown().optional(),
    errorCode: z.string().optional(),
    errorMessage: z.string().optional(),
  })),
});

export class BalanceHookError extends Error {
  constructor(readonly code: string, message: string, readonly status: number, readonly retryAfter?: number) {
    super(message);
  }
}

export type BalanceHookGrant =
  | { accountId: string; ok: true; grantId: string; accessToken: string }
  | { accountId: string; ok: false; error: BalanceHookError };

export function redactBalanceHookError(message: string, credentials: string[] = []) {
  let sanitized = message;
  for (const value of credentials) {
    if (value) sanitized = sanitized.replaceAll(value, "[ẩn]");
  }
  return sanitized.replace(/\b(?:pt_|whsec_|sec_|eyJ)[\w.+=/-]+/g, "[ẩn]").slice(0, 500);
}

const errorMessages: Record<string, string> = {
  INSUFFICIENT_SCOPE: "App Casso chưa được cấp quyền Balance Hook",
  PERMISSION_DENIED: "Tổ chức chưa có gói Balance Hook",
  ORG_MISMATCH: "Kết nối không thuộc tổ chức này hoặc đã bị huỷ",
  WRONG_CONNECTION_SERVICE: "Kết nối thuộc dịch vụ khác, cần mã kết nối Balance Hook",
  IDENTITY_REQUIRED: "Tài khoản đang chờ Casso xác thực",
  IDENTITY_CHECK_PENDING: "Tài khoản đang chờ Casso xác thực",
  INVALID_GRANT: "Quyền truy cập kết nối đã mất, cần nhận lại quyền Balance Hook",
};

function errorFields(value: unknown) {
  const fields = z.object({
    errorCode: z.string().optional(), errorMessage: z.string().optional(),
    message: z.string().optional(), error: z.unknown().optional(),
  }).safeParse(value).data;
  const nested = z.object({ errorCode: z.string().optional(), errorMessage: z.string().optional() }).safeParse(fields?.error).data;
  return {
    code: nested?.errorCode ?? fields?.errorCode ?? (typeof fields?.error === "string" ? fields.error : undefined),
    message: nested?.errorMessage ?? fields?.errorMessage ?? fields?.message,
  };
}

function rateLimited(seconds: number) {
  return new BalanceHookError("RATE_LIMIT", "Casso giới hạn tần suất, thử lại sau ít nhất 1 phút", 429, seconds);
}

function providerError(value: unknown, status: number, credentials: string[], accountId?: string) {
  const fields = errorFields(value);
  const code = (fields.code ?? "PROVIDER_ERROR").toUpperCase();
  if (status === 429 || code === "RATE_LIMIT" || code === "RATE_LIMITED") return rateLimited(60);
  if (status === 401) return new BalanceHookError("UNAUTHORIZED", "App ID hoặc App Secret Casso không hợp lệ", status);
  if (code === "NOT_FOUND" && accountId) {
    return new BalanceHookError(code, `Không tìm thấy kết nối ${accountId} trong tổ chức (có thể đã bị gỡ). Liên kết lại trên Casso Open Platform rồi cập nhật CASSO_ACCOUNTS / CASSO_ACCOUNTS_ID.`, status);
  }
  const message = errorMessages[code] ?? fields.message ?? "Casso không thể nhận quyền Balance Hook";
  return new BalanceHookError(redactBalanceHookError(code, credentials), redactBalanceHookError(message, credentials), status);
}

export function createCassoBalanceHookClient(env: Record<string, string | undefined> = process.env, fetcher = fetch) {
  const directory = readBalanceHookDirectory(env);
  const appId = env.CASSO_BALANCE_HOOK_APP_ID?.trim() || env.CASSO_APP_ID?.trim();
  const appSecret = env.CASSO_BALANCE_HOOK_APP_SECRET?.trim() || env.CASSO_APP_SECRET?.trim();
  const baseUrl = env.CASSO_OPEN_API_URL?.trim() || defaultBaseUrl;
  const credentials = [appSecret ?? "", env.CASSO_WEBHOOK_SECRET_TRANSACTIONS ?? "", env.CASSO_WEBHOOK_SECRET_GRANT ?? ""];
  let token: { value: string; expiresAt: number } | undefined;
  let pendingToken: Promise<string> | undefined;
  let blockedUntil = 0;

  async function request(path: string, init: RequestInit) {
    if (!appId || !appSecret) throw new BalanceHookError("NOT_CONFIGURED", "Thiếu CASSO_APP_ID hoặc CASSO_APP_SECRET", 503);
    if (Date.now() < blockedUntil) throw rateLimited(Math.ceil((blockedUntil - Date.now()) / 1000));
    const base = URL.parse(baseUrl);
    if (!base || base.protocol !== "https:" || base.username || base.password) {
      throw new BalanceHookError("NOT_CONFIGURED", "CASSO_OPEN_API_URL phải là URL HTTPS hợp lệ", 503);
    }
    const url = new URL(path, base);
    if (url.origin !== base.origin) throw new BalanceHookError("INVALID_URL", "Đường dẫn API Casso không hợp lệ", 500);
    try {
      return await fetcher(url, { ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5_000) });
    } catch {
      throw new BalanceHookError("PROVIDER_UNAVAILABLE", "Không kết nối được Casso Open Platform", 502);
    }
  }

  async function readResponse(response: Response, jwt?: string) {
    const data: unknown = await response.json().catch(() => null);
    if (response.ok) return data;
    const error = providerError(data, response.status, [...credentials, jwt ?? ""]);
    if (error.code !== "RATE_LIMIT") throw error;
    const retryAfter = response.headers.get("retry-after")?.trim();
    const seconds = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) :
      retryAfter ? Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000) : 60;
    const delay = Number.isFinite(seconds) ? Math.max(60, seconds) : 60;
    blockedUntil = Date.now() + delay * 1000;
    throw rateLimited(delay);
  }

  async function acquireToken() {
    const response = await request("/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    });
    const parsed = tokenResponse.safeParse(await readResponse(response));
    if (!parsed.success) throw new BalanceHookError("INVALID_TOKEN_RESPONSE", "Casso trả về token không hợp lệ", 502);
    const { access_token, expires_in, exp } = parsed.data;
    token = { value: access_token, expiresAt: Math.min(Date.now() + expires_in * 1000, (exp ?? Infinity) * 1000) };
    return token.value;
  }

  function getAccessToken() {
    if (token && token.expiresAt - Date.now() >= 60_000) return Promise.resolve(token.value);
    pendingToken ??= acquireToken().finally(() => { pendingToken = undefined; });
    return pendingToken;
  }

  async function cassoFetch(path: string, init: RequestInit) {
    const headers = new Headers(init.headers);
    let jwt = await getAccessToken();
    headers.set("Authorization", `Bearer ${jwt}`);
    let response = await request(path, { ...init, headers });
    if (response.status === 401) {
      await response.body?.cancel().catch(() => undefined);
      if (token?.value === jwt) token = undefined;
      jwt = await getAccessToken();
      headers.set("Authorization", `Bearer ${jwt}`);
      response = await request(path, { ...init, headers });
    }
    return readResponse(response, jwt);
  }

  async function claim(accountIds = directory.connections.map(({ accountId }) => accountId)): Promise<BalanceHookGrant[]> {
    const distinctIds = [...new Set(accountIds)];
    const grants: BalanceHookGrant[] = [];
    for (let index = 0; index < distinctIds.length; index += 10) {
      const batch = distinctIds.slice(index, index + 10);
      try {
        const raw = await cassoFetch("/balance-hook/v1/grant/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account_ids: batch }),
        });
        const parsed = grantResponse.safeParse(raw);
        if (!parsed.success) throw new BalanceHookError("INVALID_GRANT_RESPONSE", "Casso trả về quyền kết nối không hợp lệ", 502);
        for (const accountId of batch) {
          const match = parsed.data.results.find((entry) => entry.account_id === accountId);
          if (match?.ok && match.grant_id && match.access_token) {
            grants.push({ accountId, ok: true, grantId: match.grant_id, accessToken: match.access_token });
          } else {
            const error = providerError(match, 502, [...credentials, token?.value ?? ""], accountId);
            if (error.retryAfter) blockedUntil = Date.now() + error.retryAfter * 1000;
            grants.push({ accountId, ok: false, error });
          }
        }
      } catch (error) {
        const failure = error instanceof BalanceHookError ? error :
          new BalanceHookError("PROVIDER_UNAVAILABLE", "Không kết nối được Casso Open Platform", 502);
        for (const accountId of batch) grants.push({ accountId, ok: false, error: failure });
      }
    }
    return grants;
  }

  return {
    getAccessToken, cassoFetch, claim,
    accounts: () => directory.accounts,
    connections: () => directory.connections,
  };
}
