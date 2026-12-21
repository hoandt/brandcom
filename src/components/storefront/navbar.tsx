"use client";

import { useState, useEffect, useRef } from "react"
import { createPortal, flushSync } from "react-dom"
import { usePathname } from "next/navigation"
import Link from "next/link"
import { Logo } from "@/components/ui/logo"
import { Search, Menu, User, X, ShoppingBag, LogOut } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { useLocale, useTranslations } from "next-intl"
import { CartIcon } from "./cart-icon"
import { StorefrontSearch } from "./storefront-search"
import { isProductDetailsPath } from "./product-urgency"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { signOutAndClearCart } from "@/lib/auth/client-sign-out"
import type { Session } from "next-auth"
import { DesktopCategoryMenu, MobileCategoryMenu } from "./category-navigation"
import { useReelsDesktop } from "./use-reels-desktop"

type NavbarLink = { href: string; label: string }

export function Navbar({ session, dynamicMenu, logoUrl }: { session: Session | null; dynamicMenu?: NavbarLink[] | null; logoUrl?: string }) {
  const pathname = usePathname()
  const t = useTranslations("Navbar")
  const tAccount = useTranslations("Account")
  const deals = useTranslations("Promotions")
  const locale = useLocale()
  const desktopReels = useReelsDesktop()
  const [searchMode, setSearchMode] = useState<"keyboard" | "pointer" | null>(null)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [isCategoryOpen, setIsCategoryOpen] = useState(false)
  const searchButton = useRef<HTMLButtonElement>(null)
  const mobileMenuButton = useRef<HTMLButtonElement>(null)
  const mobileMenuClose = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!isMobileMenuOpen) return

    const previousOverflow = document.body.style.overflow
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMobileMenuOpen(false)
    }

    document.body.style.overflow = "hidden"
    const trigger = mobileMenuButton.current
    mobileMenuClose.current?.focus({ preventScroll: true })
    window.addEventListener("keydown", handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener("keydown", handleKeyDown)
      trigger?.focus({ preventScroll: true })
    }
  }, [isMobileMenuOpen])

  const usesHomepageHeader = pathname === `/${locale}` || pathname === "/" || isProductDetailsPath(pathname)
  const reelsHref = `/${locale}#home-reels`
  const fullscreenReelsHref = `/${locale}/reels`
  const isReels = pathname === fullscreenReelsHref
  const headerWidth = isReels ? "mx-auto w-full max-w-[86rem] px-4 lg:px-7" : "storefront-content"
  const headerRow = `${headerWidth} h-16 min-w-0 items-center text-foreground ${isReels ? "" : "lg:h-[4.5rem]"}`
  const reelsAction = "text-white/90 hover:bg-white/10 hover:text-white"
  const isShopActive = ["/collections/", "/categories/", "/products/"].some((segment) => pathname.includes(segment)) || isCategoryOpen
  const configuredLinks = Array.isArray(dynamicMenu) && dynamicMenu.length ? dynamicMenu : [{ href: "/pages/about-us", label: t("aboutUs") }]
  const promotionsHref = `/${locale}/promotions`
  const navigationLinks = configuredLinks.map(({ href, label }) => {
    if (/^\/(?:(?:vi|en|th)\/)?reels\/?$/.test(href)) return { href: reelsHref, label }
    return { href: href.startsWith("/") && !href.startsWith(`/${locale}`) ? `/${locale}${href}` : href, label }
  })
  if (!navigationLinks.some(({ href }) => href === promotionsHref)) {
    navigationLinks.unshift({ href: promotionsHref, label: deals("title") })
  }
  const configuredReelsLink = navigationLinks.find(({ href }) => href === reelsHref)
  const reelsLink = configuredReelsLink ?? { href: reelsHref, label: "Reels" }
  if (!configuredReelsLink) {
    const promotionsIndex = navigationLinks.findIndex(({ href }) => href === promotionsHref)
    navigationLinks.splice(promotionsIndex + 1, 0, reelsLink)
  }
  const headerLogo = (
    <Logo logoUrl={logoUrl} aria-hidden="true" className={`h-10 w-auto max-w-24 object-contain text-primary ${isReels ? "brightness-0 invert" : "lg:h-12 lg:max-w-none"}`} />
  )

  function closeSearch() {
    setSearchMode(null)
    requestAnimationFrame(() => searchButton.current?.focus({ preventScroll: true }))
  }

  return (
    <header
      data-storefront-navbar
      className={`z-50 w-full ${isReels ? "relative shrink-0 bg-transparent" : `border-b border-border/60 ${usesHomepageHeader
        ? "relative bg-white"
        : "sticky top-0 bg-white/90 backdrop-blur-md"}`}`}
    >
      <div className={`${headerRow} gap-2 lg:gap-5 xl:gap-7 ${searchMode ? "hidden" : "flex"}`}>
        <div className="flex shrink-0 items-center gap-3">
          <Link href={reelsHref} aria-label={t("logo")} className="flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-2">
            {headerLogo}
          </Link>
          {isReels && <span className="border-l border-border pl-3 font-sans text-sm font-semibold text-primary">Reels</span>}
        </div>

        <nav aria-label={t("menu")} className={`hidden h-full shrink-0 items-center gap-4 whitespace-nowrap font-sans text-sm xl:gap-6 ${isReels ? "md:flex" : "lg:flex"}`}>
          <DesktopCategoryMenu active={isShopActive} isOpen={isCategoryOpen} onOpenChange={setIsCategoryOpen}
            extraLinks={isReels ? navigationLinks.filter(({ href }) => href !== reelsHref) : undefined} />
          {!isReels && navigationLinks.map(({ href, label }, index) => {
            const active = pathname === href
            return (
              <Link key={index} href={href} prefetch={href === reelsHref ? false : undefined} aria-current={active ? "page" : undefined} className={`inline-flex min-h-11 items-center text-sm underline-offset-[6px] decoration-1 decoration-foreground/60 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 ${active ? "font-semibold text-foreground underline" : "font-medium text-muted-foreground"}`}>
                {label}
              </Link>
            )
          })}
        </nav>

        <div className="@container ml-auto min-w-11 max-w-[360px] flex-1">
          <Button
            ref={searchButton}
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("searchAction")}
            aria-expanded={searchMode !== null}
            aria-controls={searchMode ? "storefront-compact-search" : undefined}
            onClick={(event) => {
              const mode = event.detail === 0 ? "keyboard" : "pointer"
              // Commit the input and focus it during the tap so mobile browsers can open the keyboard.
              flushSync(() => {
                setIsCategoryOpen(false)
                setSearchMode(mode)
              })
            }}
            className={`ml-auto flex size-11 lg:@[240px]:hidden ${isReels ? reelsAction : "text-foreground hover:bg-stone-100 hover:text-foreground"}`}
          >
            <Search className="size-5" strokeWidth={1.65} aria-hidden="true" />
          </Button>
          <div className="hidden lg:@[240px]:block">
            <StorefrontSearch locale={locale} />
          </div>
        </div>

        <div className="flex h-full shrink-0 items-center sm:gap-1">
            {!isReels && (session?.user ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="ghost" size="icon" aria-label={session.user.name || t("accountAction")} className="size-11 text-foreground hover:bg-stone-100 hover:text-foreground">
                      {session.user.image ? (
                        <Avatar size="lg" aria-hidden="true">
                          <AvatarImage src={session.user.image} alt="" referrerPolicy="no-referrer" />
                          <AvatarFallback>
                            <User className="size-5" strokeWidth={1.65} />
                          </AvatarFallback>
                        </Avatar>
                      ) : (
                        <User className="size-5" strokeWidth={1.65} aria-hidden="true" />
                      )}
                    </Button>
                  }
                />
                <DropdownMenuContent align="end" className="w-56 rounded-xl bg-card p-1.5 shadow-lg border-border/75">
                  <DropdownMenuItem className="cursor-pointer py-2.5 text-sm font-medium" render={<Link href={`/${locale}/account/orders`} />}>
                    <ShoppingBag className="mr-2 h-4 w-4 text-muted-foreground" />
                    {tAccount("sidebarOrders") || "Đơn Mua"}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="cursor-pointer py-2.5 text-sm font-medium" render={<Link href={`/${locale}/account/profile`} />}>
                    <User className="mr-2 h-4 w-4 text-muted-foreground" />
                    {tAccount("sidebarProfile") || "Tài Khoản Của Tôi"}
                  </DropdownMenuItem>

                  <DropdownMenuSeparator className="my-1" />
                  <DropdownMenuItem
                    className="cursor-pointer py-2.5 text-sm font-medium text-destructive focus:bg-destructive/10 focus:text-destructive"
                    onClick={() => void signOutAndClearCart({ callbackUrl: `/${locale}` })}
                  >
                    <LogOut className="mr-2 h-4 w-4" />
                    {tAccount("signOut") || "Đăng Xuất"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button variant="ghost" size="icon" aria-label={t("accountAction")} className="size-11 text-foreground hover:bg-stone-100 hover:text-foreground" render={<Link href={`/${locale}/login`} />}>
                <User className="size-5" strokeWidth={1.65} />
              </Button>
            ))}


            <CartIcon className={isReels ? reelsAction : undefined} />
            {!isReels && <Button
              ref={mobileMenuButton}
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("menu")}
              aria-expanded={isMobileMenuOpen}
              aria-controls="mobile-catalogue-menu"
              onClick={() => setIsMobileMenuOpen(true)}
              className="size-11 text-foreground hover:bg-stone-100 hover:text-foreground lg:hidden"
            >
              <Menu className="size-5" strokeWidth={1.65} />
            </Button>}
            {!isReels && isMobileMenuOpen && typeof document !== "undefined" && createPortal(
              <div
                id="mobile-catalogue-menu"
                role="dialog"
                aria-modal="true"
                aria-label={t("menu")}
                className="fixed inset-0 z-[100] flex h-dvh w-screen flex-col overflow-hidden bg-background font-sans text-foreground animate-in fade-in duration-150 lg:hidden"
              >
                <div className="storefront-content flex h-16 shrink-0 items-center justify-between gap-2 border-b">
                  <Link href={reelsHref} aria-label={t("logo")} onClick={() => setIsMobileMenuOpen(false)} className="flex min-h-11 items-center">{headerLogo}</Link>
                  <button ref={mobileMenuClose} type="button" onClick={() => setIsMobileMenuOpen(false)} className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-foreground" aria-label={t("closeMenu")}><X className="size-5" strokeWidth={1.65} /></button>
                </div>
                <Link href={promotionsHref} aria-current={pathname === promotionsHref ? "page" : undefined}
                  onClick={() => setIsMobileMenuOpen(false)} className="mx-4 mb-2 flex min-h-11 items-center border-b border-border px-2 text-sm font-semibold text-primary">
                  {deals("title")}
                </Link>
                <Link href={desktopReels ? reelsLink.href : fullscreenReelsHref} prefetch={false} onClick={() => setIsMobileMenuOpen(false)}
                  className="mx-4 mb-2 flex min-h-11 items-center border-b border-border px-2 text-sm font-semibold text-primary">
                  {reelsLink.label}
                </Link>
                <MobileCategoryMenu onNavigate={() => setIsMobileMenuOpen(false)} />
              </div>,
              document.body,
            )}
        </div>
      </div>
      {searchMode && (
        <div
          id="storefront-compact-search"
          className={`${headerRow} flex gap-2`}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.preventDefault()
              closeSearch()
            }
          }}
        >
          <StorefrontSearch
            locale={locale}
            focusOnMount={searchMode}
            onNavigate={() => setSearchMode(null)}
          />
          <Button type="button" variant="ghost" size="icon" aria-label={t("closeSearch")} onClick={closeSearch}
            className={`size-11 ${isReels ? reelsAction : "text-foreground hover:bg-stone-100 hover:text-foreground"}`}>
            <X className="size-5" strokeWidth={1.65} aria-hidden="true" />
          </Button>
        </div>
      )}
    </header>
  )
}
