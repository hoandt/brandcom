import { NextResponse, type NextRequest } from "next/server"

import { auth } from "@/auth"
import { beginZaloOAuth, getZaloLoginLocale, getZaloOAuthConfig, zaloOAuthResponseHeaders } from "@/lib/auth/zalo-oauth"

export async function GET(request: NextRequest) {
  const config = getZaloOAuthConfig()
  if (!config) {
    return NextResponse.json({ error: "ZALO_LOGIN_UNAVAILABLE" }, { status: 503, headers: zaloOAuthResponseHeaders })
  }

  const params = request.nextUrl.searchParams
  const locale = params.get("locale")
  const wantsPhoneChange = params.get("changePhone") === "1"
  const userId = wantsPhoneChange ? (await auth())?.user?.id : undefined
  const responseOptions = { status: 303, headers: zaloOAuthResponseHeaders }
  if (wantsPhoneChange && !userId) {
    return NextResponse.redirect(new URL(`/${getZaloLoginLocale(locale)}/login`, config.origin), responseOptions)
  }

  const authorization = await beginZaloOAuth(config, locale, params.get("redirectTo"), userId)
  return NextResponse.redirect(authorization, responseOptions)
}
