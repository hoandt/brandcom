import createMiddleware from 'next-intl/middleware';
import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "./auth.config";
import { isAdminApiPath } from "./lib/admin-access";
import { checkoutPaymentPath, checkoutReceiptCookie, orderDetailsPath, thankYouPath } from "./lib/checkout-confirmation";
import { isAuriaAffiliateHost } from "./lib/swifthub-affiliate";

const intlMiddleware = createMiddleware({
  locales: ['en', 'vi', 'th'],
  defaultLocale: 'vi',
  localeDetection: false
});

const authMiddleware = NextAuth(authConfig).auth;

export default authMiddleware((req) => {
  if (isAdminApiPath(req.nextUrl.pathname)) return NextResponse.next();
  const [, locale] = req.nextUrl.pathname.split("/");
  if (["vi", "en", "th"].includes(locale) && req.nextUrl.pathname === `/${locale}${thankYouPath}`) {
    const params = req.nextUrl.searchParams;
    const paymentOrder = params.get("paymentOrder");
    const id = paymentOrder ?? params.get("orderId");
    const number = params.get("orderNumber");
    const validId = id && /^[A-Za-z0-9_-]{1,128}$/.test(id);
    const cookie = validId ? req.cookies.get(checkoutReceiptCookie(id)) : undefined;
    const documentVisit = req.method === "GET" && req.headers.get("accept")?.includes("text/html") &&
      !req.headers.has("rsc") && !req.headers.has("next-router-prefetch") &&
      !(req.headers.get("sec-purpose") ?? req.headers.get("purpose"))?.includes("prefetch");

    if (!documentVisit || !cookie || cookie.value !== number) {
      const fallback = validId
        ? (paymentOrder ? checkoutPaymentPath(locale, id) : orderDetailsPath(locale, id))
        : `/${locale}/account/orders`;
      const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))?.split(",")[0].trim().toLowerCase().replace(/:443$/, "");
      const origin = isAuriaAffiliateHost(host) ? `https://${host}` : req.url;
      return NextResponse.redirect(new URL(fallback, origin), { status: 303, headers: { "Cache-Control": "private, no-store" } });
    }

    // Consume the receipt on this document response. Reloads go to the durable order or payment URL.
    const response = intlMiddleware(req);
    response.cookies.set(cookie.name, "", { path: "/", maxAge: 0 });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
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
