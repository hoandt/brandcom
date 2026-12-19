import { ChevronDown, Clapperboard, X } from "lucide-react"
import { useTranslations } from "next-intl"

const action = "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f6afc5] sm:px-3"

export function HomepageReelsHeader({ loading = false }: { loading?: boolean }) {
  const t = useTranslations("Homepage.sections")

  return (
    <header className="shrink-0 border-b border-white/12 bg-[#21161c] text-white" data-homepage-reels-header>
      <div className="mx-auto flex min-h-12 max-w-[86rem] items-center justify-between gap-2 px-3 py-1 sm:px-5">
        <h2 id={loading ? undefined : "home-reels-title"} className="m-0 flex items-center gap-2 text-lg font-semibold leading-tight text-white">
          <Clapperboard className="size-5 shrink-0 text-[#f6afc5]" aria-hidden />
          {t("reels")}
        </h2>
        <nav aria-label={t("navigation")} inert={loading || undefined} className="flex items-center gap-1 sm:gap-2">
          <a href="#home-hero" className={`${action} bg-white/12 hover:bg-white/20`}>
            {t("nextSection")}
            <ChevronDown className="size-4" aria-hidden />
          </a>
          <a href="#home-shopping" aria-label={t("skipReels")} title={t("skipReels")} className={`${action} hover:bg-white/12`}>
            <X className="size-4" aria-hidden />
            <span className="hidden sm:inline">{t("skipReels")}</span>
          </a>
        </nav>
      </div>
    </header>
  )
}
