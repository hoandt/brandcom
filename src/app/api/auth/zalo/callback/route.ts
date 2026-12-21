import { NextResponse, type NextRequest } from "next/server"

import { signIn } from "@/auth"
import {
  clearZaloOAuthFlow,
  getZaloOAuthConfig,
  readZaloOAuthFlow,
  zaloOAuthProviderId,
  zaloOAuthResponseHeaders,
} from "@/lib/auth/zalo-oauth"

export async function GET(request: NextRequest) {
  const config = getZaloOAuthConfig()
  const params = request.nextUrl.searchParams
  const state = params.get("state")
  const flow = config && state ? await readZaloOAuthFlow(config, state) : null
  const origin = config?.origin ?? request.nextUrl.origin
  const responseOptions = { status: 303, headers: zaloOAuthResponseHeaders }

  if (config && flow) {
    const code = params.get("code")
    if (code && !params.has("error")) {
      const result: unknown = await signIn(zaloOAuthProviderId, {
        code,
        state: flow.state,
        redirect: false,
        redirectTo: "/",
      }).catch(() => null)

      if (typeof result === "string" && new URL(result, origin).pathname === "/") {
        const profile = new URL(`/${flow.locale}/account/profile`, origin)
        profile.searchParams.set("verifyPhone", "1")
        profile.searchParams.set("redirectTo", flow.redirectTo)
        return NextResponse.redirect(profile, responseOptions)
      }
    } else {
      await clearZaloOAuthFlow(config, flow.state)
    }
  }

  const login = new URL(`/${flow?.locale ?? "vi"}/login`, origin)
  login.searchParams.set("zaloError", "1")
  if (flow) login.searchParams.set("redirectTo", flow.redirectTo)
  return NextResponse.redirect(login, responseOptions)
}
