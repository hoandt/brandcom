"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import { useEffect, useState } from "react"
import { X } from "lucide-react"
import { brandConfig } from "@/lib/brand-config"
import { cn } from "@/lib/utils"
import { isProductDetailsPath } from "./product-urgency"

const dismissalSeconds = 24 * 60 * 60

interface TopbarProps {
  data?: {
    text?: string
    href?: string
    backgroundColor?: string
    textColor?: string
    speed?: number
  } | null
  initialDismissedUntil: number
}

export function Topbar({ data, initialDismissedUntil }: TopbarProps) {
  const pathname = usePathname()
  const locale = useLocale()
  const t = useTranslations("Navbar")
  const [dismissedUntil, setDismissedUntil] = useState(initialDismissedUntil)

  useEffect(() => {
    if (!dismissedUntil) return
    const remaining = Math.max(0, Math.min(dismissedUntil - Date.now(), dismissalSeconds * 1000))
    const timeout = window.setTimeout(() => setDismissedUntil(0), remaining)
    return () => window.clearTimeout(timeout)
  }, [dismissedUntil])

  if (!data?.text || dismissedUntil || pathname === `/${locale}/reels`) return null

  const compact = pathname === `/${locale}` || pathname === "/" || isProductDetailsPath(pathname)
  const backgroundColor =
    !data.backgroundColor || data.backgroundColor.toLowerCase() === "#e11d48"
      ? "var(--primary)"
      : data.backgroundColor
  const textColor = data.textColor || "#ffffff"
  const animationDuration = `${data.speed || 20}s`

  function dismissAnnouncement() {
    const expires = Date.now() + dismissalSeconds * 1000
    setDismissedUntil(expires)
    document.cookie = `${brandConfig.topbarDismissalCookie}=${expires}; Max-Age=${dismissalSeconds}; Path=/; SameSite=Lax`
  }

  const content = compact ? (
    <span className="block px-12 py-1.5 text-center text-[0.8125rem] leading-4">{data.text}</span>
  ) : (
    <>
      <span className="sr-only">{data.text}</span>
      <div aria-hidden="true" className="me-10 flex overflow-hidden">
        {[0, 1].map((copy) => (
          <div key={copy} className="flex min-w-full shrink-0 animate-marquee justify-around gap-8 py-2 pl-8 text-xs font-semibold uppercase tracking-wider" style={{ animationDuration }}>
            {Array.from({ length: 10 }, (_, index) => <span key={index}>{data.text}</span>)}
          </div>
        ))}
      </div>
    </>
  )

  return (
    <div
      data-storefront-topbar
      className={cn("relative w-full overflow-hidden", compact ? "bg-[#fbf7f1] text-stone-700" : "z-[60] animate-in fade-in slide-in-from-top-4 duration-500")}
      style={compact ? undefined : { backgroundColor, color: textColor }}
    >
      {data.href ? <Link href={data.href} className="block w-full focus-visible:outline-2 focus-visible:-outline-offset-2">{content}</Link> : content}
      <button type="button" aria-label={t("dismissAnnouncement")} onClick={dismissAnnouncement}
        className="absolute inset-y-0 end-0 grid w-10 cursor-pointer place-items-center transition-colors hover:bg-current/10 focus-visible:outline-2 focus-visible:-outline-offset-2">
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}
