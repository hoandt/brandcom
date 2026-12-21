import "server-only"

import { createHash, randomBytes, randomInt } from "node:crypto"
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
const verifierAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
const statePattern = /^[a-f0-9]{64}$/
const loginLocale = z.enum(["vi", "en", "th"])
const flowSchema = z.object({
  state: z.string(),
  appId: z.string(),
  verifier: z.string().regex(/^[A-Za-z0-9]{43}$/),
  locale: loginLocale,
  redirectTo: z.string(),
  exp: z.number(),
})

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
) {
  const locale = loginLocale.catch("vi").parse(requestedLocale)
  const redirectTo = safeStoreLoginRedirect(requestedRedirect, locale)
  const state = randomBytes(32).toString("hex")
  let verifier: string
  do {
    verifier = Array.from({ length: 43 }, () => verifierAlphabet[randomInt(verifierAlphabet.length)]).join("")
  } while (!/[A-Z]/.test(verifier) || !/[a-z]/.test(verifier) || !/[0-9]/.test(verifier))

  // Zalo hashes the ASCII verifier and uses standard Base64 without padding.
  const challenge = createHash("sha256").update(verifier, "ascii").digest("base64").replace(/=+$/, "")
  const cookieName = flowCookieName(config, state)
  const encryptedFlow = await encode({
    token: { state, appId: config.appId, verifier, locale, redirectTo },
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

const tokenSchema = z.object({ access_token: z.string().min(1), error: z.literal(0).optional() })
const profileSchema = z.object({
  id: z.string().min(1),
  name: z.string().nullish(),
  picture: z.object({ data: z.object({ url: z.string().nullish() }).nullish() }).nullish(),
  error: z.literal(0).optional(),
})

export async function fetchZaloOAuthProfile(config: ZaloOAuthConfig, code: string, verifier: string) {
  const tokenResponse = await fetch("https://oauth.zaloapp.com/v4/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", secret_key: config.secretKey },
    body: new URLSearchParams({
      code,
      app_id: config.appId,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  })
  const token = tokenResponse.ok ? tokenSchema.safeParse(await tokenResponse.json().catch(() => null)) : null
  if (!token?.success) throw new Error("Zalo authorization code exchange failed")

  const profileResponse = await fetch("https://graph.zalo.me/v2.0/me?fields=id,name,picture", {
    headers: { access_token: token.data.access_token },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  })
  const profile = profileResponse.ok ? profileSchema.safeParse(await profileResponse.json().catch(() => null)) : null
  if (!profile?.success) throw new Error("Zalo profile request failed")

  const pictureUrl = profile.data.picture?.data?.url
  return {
    id: profile.data.id,
    name: profile.data.name?.trim() || null,
    image: pictureUrl?.startsWith("https://") && URL.canParse(pictureUrl) ? pictureUrl : null,
  }
}
