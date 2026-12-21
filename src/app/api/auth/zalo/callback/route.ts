import { NextResponse, type NextRequest } from "next/server"
import { AuthError } from "next-auth"

import { auth, signIn } from "@/auth"
import {
  clearZaloOAuthFlow,
  getZaloOAuthConfig,
  grantZaloPhoneChange,
  readZaloOAuthFlow,
  zaloOAuthProviderId,
  zaloOAuthResponseHeaders,
  ZaloProfileUnavailableError,
} from "@/lib/auth/zalo-oauth"

export async function GET(request: NextRequest) {
  const config = getZaloOAuthConfig()
  const params = request.nextUrl.searchParams
  const state = params.get("state")
  const flow = config && state ? await readZaloOAuthFlow(config, state) : null
  const origin = config?.origin ?? request.nextUrl.origin
  const responseOptions = { status: 303, headers: zaloOAuthResponseHeaders }
  let profileUnavailable = false

  if (config && flow) {
    const phoneChangeUserId = flow.phoneChangeUserId
    const profile = new URL(`/${flow.locale}/account/profile`, origin)
    const code = params.get("code")
    const sameSession = !phoneChangeUserId || (await auth())?.user?.id === phoneChangeUserId
    if (code && !params.has("error") && sameSession) {
      const result: unknown = await signIn(zaloOAuthProviderId, {
        code,
        state: flow.state,
        redirect: false,
        redirectTo: "/",
      }).catch((error: unknown) => {
        const cause = error instanceof AuthError ? error.cause?.err : error
        profileUnavailable = cause instanceof ZaloProfileUnavailableError
        return null
      })

      if (typeof result === "string" && new URL(result, origin).pathname === "/") {
        if (phoneChangeUserId) {
          await grantZaloPhoneChange(config, phoneChangeUserId)
          profile.searchParams.set("changePhone", "1")
        } else {
          profile.searchParams.set("verifyPhone", "1")
          profile.searchParams.set("redirectTo", flow.redirectTo)
        }
        return NextResponse.redirect(profile, responseOptions)
      }
    } else {
      await clearZaloOAuthFlow(config, flow.state)
    }

    if (phoneChangeUserId) {
      profile.searchParams.set("changePhoneError", "1")
      return NextResponse.redirect(profile, responseOptions)
    }
  }

  const login = new URL(`/${flow?.locale ?? "vi"}/login`, origin)
  login.searchParams.set("zaloError", profileUnavailable ? "unavailable" : "1")
  if (flow) login.searchParams.set("redirectTo", flow.redirectTo)
  return NextResponse.redirect(login, responseOptions)
}
