import createMiddleware from 'next-intl/middleware';
import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "./auth.config";
import { isAdminApiPath } from "./lib/admin-access";

const intlMiddleware = createMiddleware({
  locales: ['en', 'vi', 'th'],
  defaultLocale: 'vi',
  localeDetection: false
});

const authMiddleware = NextAuth(authConfig).auth;

export default authMiddleware((req) => {
  if (isAdminApiPath(req.nextUrl.pathname)) return NextResponse.next();
  return intlMiddleware(req);
});

export const config = {
  matcher: [
    // Match all pathnames except for
    // - Public API routes
    // - _next (static files)
    // - metadata files (e.g. icon.svg, favicon.ico, sitemap.xml, robots.txt)
    // - public storefront assets and design previews
    '/((?!api|_next/static|_next/image|favicon.ico|icon[.]svg$|sitemap.xml|robots.txt|banners/|videos/|previews/vietqr/|.*\\.(?:png|jpe?g|webp|svg|ico|gif|avif)$).*)',
    '/api/admin/:path*',
    // Match all locales
    '/',
    '/(en|vi|th)/:path*'
  ]
};
