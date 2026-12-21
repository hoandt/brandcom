import { NextResponse, type NextRequest } from "next/server"

import { beginZaloOAuth, getZaloOAuthConfig, zaloOAuthResponseHeaders } from "@/lib/auth/zalo-oauth"

export async function GET(request: NextRequest) {
  const config = getZaloOAuthConfig()
  if (!config) {
    return NextResponse.json({ error: "ZALO_LOGIN_UNAVAILABLE" }, { status: 503, headers: zaloOAuthResponseHeaders })
  }

  const params = request.nextUrl.searchParams
  const authorization = await beginZaloOAuth(config, params.get("locale"), params.get("redirectTo"))
  return NextResponse.redirect(authorization, { status: 303, headers: zaloOAuthResponseHeaders })
}
