import "server-only"

import { createHash, randomBytes, randomInt } from "node:crypto"
import { get } from "node:https"
import { json } from "node:stream/consumers"
import { cookies } from "next/headers"
import { decode, encode } from "next-auth/jwt"
import { z } from "zod"

import { safeStoreLoginRedirect } from "@/lib/auth/store-login-redirect"

export const zaloOAuthProviderId = "zalo"
export const zaloOAuthResponseHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
}

const flowLifetime = 10 * 60
const phoneChangeLifetime = 10 * 60
const verifierAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
const statePattern = /^[a-f0-9]{64}$/
const loginLocale = z.enum(["vi", "en", "th"])
const flowSchema = z.object({
  state: z.string(),
  appId: z.string(),
  verifier: z.string().regex(/^[A-Za-z0-9]{43}$/),
  locale: loginLocale,
  redirectTo: z.string(),
  phoneChangeUserId: z.string().min(1).optional(),
  exp: z.number(),
})

export function getZaloLoginLocale(requestedLocale: string | null) {
  return loginLocale.catch("vi").parse(requestedLocale)
}

export function getZaloOAuthConfig() {
  const appId = process.env.ZALO_APP_ID?.trim()
  const secretKey = process.env.ZALO_SECRET_KEY?.trim()
  const redirectUri = process.env.ZALO_REDIRECT_URI?.trim()
  const authSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET

  if (!appId || !secretKey || !redirectUri || !authSecret || !URL.canParse(redirectUri)) {
    return null
  }

  const callback = new URL(redirectUri)
  const secure = callback.protocol === "https:"
  const allowHttp = process.env.NODE_ENV !== "production" && callback.protocol === "http:"
  if (
    (!secure && !allowHttp) ||
    callback.pathname !== "/api/auth/zalo/callback" ||
    callback.username || callback.password || callback.hash
  ) {
    return null
  }

  return { appId, secretKey, redirectUri, authSecret, secure, origin: callback.origin }
}

type ZaloOAuthConfig = NonNullable<ReturnType<typeof getZaloOAuthConfig>>

function flowCookieName(config: ZaloOAuthConfig, state: string) {
  return `${config.secure ? "__Host-" : ""}auria.zalo-oauth.${state}`
}

function flowCookieOptions(config: ZaloOAuthConfig) {
  return { httpOnly: true, secure: config.secure, sameSite: "lax" as const, path: "/" }
}

export async function beginZaloOAuth(
  config: ZaloOAuthConfig,
  requestedLocale: string | null,
  requestedRedirect: string | null,
  phoneChangeUserId?: string,
) {
  const locale = getZaloLoginLocale(requestedLocale)
  const redirectTo = safeStoreLoginRedirect(requestedRedirect, locale)
  const state = randomBytes(32).toString("hex")
  let verifier: string
  do {
    verifier = Array.from({ length: 43 }, () => verifierAlphabet[randomInt(verifierAlphabet.length)]).join("")
  } while (!/[A-Z]/.test(verifier) || !/[a-z]/.test(verifier) || !/[0-9]/.test(verifier))

  // Zalo's token endpoint expects the unpadded Base64url S256 challenge.
  const challenge = createHash("sha256").update(verifier, "ascii").digest("base64url")
  const cookieName = flowCookieName(config, state)
  const encryptedFlow = await encode({
    token: { state, appId: config.appId, verifier, locale, redirectTo, phoneChangeUserId },
    secret: config.authSecret,
    salt: cookieName,
    maxAge: flowLifetime,
  })
  const jar = await cookies()
  jar.set(cookieName, encryptedFlow, { ...flowCookieOptions(config), maxAge: flowLifetime })

  const authorization = new URL("https://oauth.zaloapp.com/v4/permission")
  authorization.search = new URLSearchParams({
    app_id: config.appId,
    redirect_uri: config.redirectUri,
    code_challenge: challenge,
    state,
  }).toString()
  return authorization
}

export async function readZaloOAuthFlow(config: ZaloOAuthConfig, state: string) {
  if (!statePattern.test(state)) return null

  const name = flowCookieName(config, state)
  const token = (await cookies()).get(name)?.value
  if (!token) return null

  const flow = flowSchema.safeParse(await decode({ token, secret: config.authSecret, salt: name }).catch(() => null))
  if (!flow.success || flow.data.state !== state || flow.data.appId !== config.appId || flow.data.exp * 1000 <= Date.now()) {
    return null
  }

  return flow.data
}

export async function clearZaloOAuthFlow(config: ZaloOAuthConfig, state: string) {
  const jar = await cookies()
  jar.set(flowCookieName(config, state), "", { ...flowCookieOptions(config), maxAge: 0 })
}

function phoneChangeCookieName(config: ZaloOAuthConfig) {
  return `${config.secure ? "__Host-" : ""}auria.zalo-phone-change`
}

export async function grantZaloPhoneChange(config: ZaloOAuthConfig, userId: string) {
  const name = phoneChangeCookieName(config)
  const value = await encode({
    token: { sub: userId, appId: config.appId },
    secret: config.authSecret,
    salt: name,
    maxAge: phoneChangeLifetime,
  })
  const jar = await cookies()
  jar.set(name, value, { ...flowCookieOptions(config), maxAge: phoneChangeLifetime })
}

export async function canChangeZaloPhone(config: ZaloOAuthConfig, userId: string) {
  const name = phoneChangeCookieName(config)
  const token = (await cookies()).get(name)?.value
  if (!token) return false
  const grant = await decode({ token, secret: config.authSecret, salt: name }).catch(() => null)
  return Boolean(grant?.sub === userId && grant.appId === config.appId && grant.exp && grant.exp * 1000 > Date.now())
}

export async function clearZaloPhoneChange(config: ZaloOAuthConfig) {
  const jar = await cookies()
  jar.set(phoneChangeCookieName(config), "", { ...flowCookieOptions(config), maxAge: 0 })
}

const tokenSchema = z.object({ access_token: z.string().min(1), error: z.literal(0).optional() })
const profileSchema = z.object({
  id: z.string().min(1),
  name: z.string().nullish(),
  picture: z.object({ data: z.object({ url: z.string().nullish() }).nullish() }).nullish(),
  error: z.literal(0).optional(),
})

const providerErrorCode = z.union([z.number().int(), z.string().regex(/^-?\d{1,8}$/)]).optional().catch(undefined)
const providerErrorSchema = z.object({ error: providerErrorCode, error_code: providerErrorCode })

export class ZaloOAuthError extends Error {}
export class ZaloProfileUnavailableError extends ZaloOAuthError {}

function requestZaloProfileThroughTunnel(
  url: string,
  headers: HeadersInit | undefined,
  port: string,
  signal: AbortSignal,
) {
  const endpoint = new URL(url)
  return new Promise<Pick<Response, "status" | "ok" | "json">>((resolve, reject) => {
    get(endpoint, {
      hostname: "127.0.0.1",
      port,
      // Keep the Zalo TLS identity and HTTP host when connecting to the SSH listener.
      servername: endpoint.hostname,
      headers: { ...Object.fromEntries(new Headers(headers)), host: endpoint.host },
      agent: false,
      rejectUnauthorized: true,
      signal,
    }, (response) => {
      const status = response.statusCode ?? 502
      resolve({ status, ok: status >= 200 && status < 300, json: () => json(response) })
    }).once("error", reject)
  })
}

async function requestZaloOAuth<T>(
  step: "token exchange" | "profile lookup",
  url: string,
  init: RequestInit,
  schema: z.ZodType<T>,
) {
  const signal = AbortSignal.timeout(10_000)
  const tunnelPort = step === "profile lookup" ? process.env.ZALO_PROFILE_TUNNEL_PORT?.trim() : undefined
  const request = tunnelPort
    ? requestZaloProfileThroughTunnel(url, init.headers, tunnelPort, signal)
    : fetch(url, { ...init, cache: "no-store", redirect: "error", signal })
  function throwRequestFailure(): never {
    const message = `Zalo ${step} request failed`
    if (tunnelPort) throw new ZaloProfileUnavailableError(message)
    throw new ZaloOAuthError(message)
  }

  const response = await request.catch(throwRequestFailure)
  const body: unknown = await response.json().catch((error: unknown) => {
    if (tunnelPort && !(error instanceof SyntaxError)) throwRequestFailure()
    return null
  })
  const parsed = schema.safeParse(body)
  if (response.ok && parsed.success) return parsed.data

  const providerError = providerErrorSchema.safeParse(body)
  const code = providerError.success ? providerError.data.error ?? providerError.data.error_code : undefined
  const details = [`HTTP ${response.status}`]
  if (code !== undefined && Number(code) !== 0) {
    details.push(`Zalo error ${code}`)
  } else if (response.ok && !parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join(".") || "response")
    details.push(`invalid ${[...new Set(fields)].join(", ")}`)
  }

  const message = `Zalo ${step} failed (${details.join(", ")})`
  if (step === "profile lookup" && Number(code) === -501) {
    throw new ZaloProfileUnavailableError(message)
  }
  throw new ZaloOAuthError(message)
}

export async function fetchZaloOAuthProfile(config: ZaloOAuthConfig, code: string, verifier: string) {
  const token = await requestZaloOAuth("token exchange", "https://oauth.zaloapp.com/v4/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", secret_key: config.secretKey },
    body: new URLSearchParams({
      code,
      app_id: config.appId,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  }, tokenSchema)

  const profile = await requestZaloOAuth("profile lookup", "https://graph.zalo.me/v2.0/me?fields=id,name,picture", {
    headers: { access_token: token.access_token },
  }, profileSchema)

  const pictureUrl = profile.picture?.data?.url
  return {
    id: profile.id,
    name: profile.name?.trim() || null,
    image: pictureUrl?.startsWith("https://") && URL.canParse(pictureUrl) ? pictureUrl : null,
  }
}
