import { Navbar } from "@/components/storefront/navbar"
import { Topbar } from "@/components/storefront/topbar"
import { Footer } from "@/components/storefront/footer"
import { ZaloChatWidget } from "@/components/storefront/zalo-chat-widget"
import { swiftHubEnabled, swiftHubScript } from "@/lib/swifthub-affiliate"
import { CartDrawerProvider } from "@/components/store/cart-drawer-context"
import { getLocale } from "next-intl/server"
import { cookies } from "next/headers"
import { auth } from "@/auth"
import { getDynamicComponent } from "@/lib/dynamic-components"
import { brandConfig, defaultAuriaBareLogoUrl, isDefaultAuriaBrand } from "@/lib/brand-config"

export default async function StoreLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [locale, session, mainMenu, footerData, themeData, topbarData, cookieStore] = await Promise.all([
    getLocale(),
    auth(),
    getDynamicComponent("main-navbar"),
    getDynamicComponent("footer"),
    getDynamicComponent<{ logoUrl?: string }>("theme-settings"),
    getDynamicComponent("top-bar"),
    cookies(),
  ]);

  const logoUrl = themeData?.logoUrl || (isDefaultAuriaBrand ? defaultAuriaBareLogoUrl : undefined);
  const dismissedUntil = Number(cookieStore.get(brandConfig.topbarDismissalCookie)?.value);
  const topbarDismissedUntil = Number.isFinite(dismissedUntil) && dismissedUntil > Date.now() ? dismissedUntil : 0;

  return (
    <div data-storefront-layout className="flex min-h-screen flex-col">
      <Topbar data={topbarData} initialDismissedUntil={topbarDismissedUntil} />
      <CartDrawerProvider userId={session?.user?.id}>
        <Navbar session={session} dynamicMenu={mainMenu} logoUrl={logoUrl} />
        <main className="flex-1">{children}</main>
      </CartDrawerProvider>
      <Footer locale={locale} dynamicFooter={footerData} logoUrl={logoUrl} />
      {swiftHubEnabled && <script defer src={swiftHubScript} />}
      <ZaloChatWidget locale={locale} />
    </div>
  )
}
