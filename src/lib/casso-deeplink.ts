import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { vietQrAppId, type VietQrAppPlatform } from "@/lib/vietqr-bank-apps";

const tokenResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  exp: z.coerce.number().int().positive().optional(),
});
const appsResponse = z.object({
  fiApps: z.array(z.object({
    app: vietQrAppId,
    appName: z.string().trim().min(1).max(100),
    appLogo: z.string().url().refine((url) => url.startsWith("https://")).catch(""),
    fiName: z.string(),
    autofill: z.union([z.literal(0), z.literal(1)]),
  })),
});
const createInput = z.object({
  app: vietQrAppId,
  account: z.string().regex(/^[A-Za-z0-9]+$/),
  bankCode: z.string().regex(/^[A-Za-z0-9]+$/),
  amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  note: z.string(),
  payeeName: z.string().optional(),
});
const deeplinkResponse = z.object({ deeplink: z.object({ deeplinkUrl: z.string().url() }) });
const knownApiErrors = new Set([
  "invalid_transaction_note", "redirect_uri_not_registered", "redirect_uri_too_long", "INVALID_PARAM",
  "unauthorized", "insufficient_scope", "plan_required", "quota_exceeded", "rate_limited",
  "upstream_unavailable", "upstream_not_configured",
]);

export class CassoDeeplinkError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code);
  }
}

async function apiError(response: Response, fallback: string) {
  const body = await response.json().catch(() => null);
  const code = typeof body?.error === "string" ? body.error : body?.error?.code ?? body?.code;
  return new CassoDeeplinkError(knownApiErrors.has(code) ? code : fallback, response.status);
}

export function createCassoDeeplinkClient(config: { baseUrl: string; appId: string; appSecret: string; redirectUrl: string }) {
  let token: { value: string; expiresAt: number } | undefined;
  let tokenRequest: Promise<string> | undefined;

  async function request(path: string, init: RequestInit) {
    try {
      return await fetch(new URL(path, config.baseUrl), {
        ...init,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(4_000),
      });
    } catch {
      throw new CassoDeeplinkError("upstream_unavailable", 503);
    }
  }

  async function fetchToken() {
    const response = await request("/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app_id: config.appId, app_secret: config.appSecret }),
    });
    if (!response.ok) throw await apiError(response, "CASSO_AUTH_UNAVAILABLE");

    const data = tokenResponse.parse(await response.json());
    token = {
      value: data.access_token,
      expiresAt: Math.min(Date.now() + data.expires_in * 1_000, (data.exp ?? Infinity) * 1_000),
    };
    return token.value;
  }

  function getToken() {
    if (token && token.expiresAt - Date.now() >= 60_000) return Promise.resolve(token.value);
    tokenRequest ??= fetchToken().finally(() => { tokenRequest = undefined; });
    return tokenRequest;
  }

  async function authorizedRequest(path: string, body?: object) {
    let accessToken = await getToken();
    let refreshed = false;
    let gatewayRetries = 0;

    while (true) {
      const response = await request(path, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(body && { "Content-Type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      });

      if (response.status === 401 && !refreshed) {
        refreshed = true;
        if (token?.value === accessToken) token = undefined;
        await response.body?.cancel().catch(() => undefined);
        accessToken = await getToken();
      } else if ((response.status === 502 || response.status === 503) && gatewayRetries < 2) {
        await response.body?.cancel().catch(() => undefined);
        await delay(125 * 2 ** gatewayRetries);
        gatewayRetries++;
      } else {
        if (!response.ok) throw await apiError(response, "CASSO_DEEPLINK_UNAVAILABLE");
        return response;
      }
    }
  }

  async function listApps(platform: VietQrAppPlatform) {
    const response = await authorizedRequest(`/deeplink/v1/apps?os=${platform}`);
    return appsResponse.parse(await response.json()).fiApps;
  }

  async function create(input: z.input<typeof createInput>) {
    const parsed = createInput.safeParse(input);
    if (!parsed.success) throw new CassoDeeplinkError("INVALID_PARAM", 400);
    const { app, account, bankCode, amount, note, payeeName } = parsed.data;
    if (!note.trim() || /[^A-Za-z0-9 ]/.test(note)) {
      throw new CassoDeeplinkError("invalid_transaction_note", 400);
    }

    const response = await authorizedRequest("/deeplink/v1/create", {
      app,
      payeeAddress: `${account}@${bankCode.toLowerCase()}`,
      payeeName,
      amount,
      transactionNote: note,
      redirectUrl: config.redirectUrl,
    });
    const { deeplink: { deeplinkUrl } } = deeplinkResponse.parse(await response.json());
    const hosted = new URL(deeplinkUrl);
    if (hosted.origin !== "https://dl.cas.so" || hosted.pathname !== "/pay" || hosted.username || hosted.password) {
      throw new CassoDeeplinkError("CASSO_INVALID_DEEPLINK", 502);
    }
    return deeplinkUrl;
  }

  return { getToken, listApps, create };
}
