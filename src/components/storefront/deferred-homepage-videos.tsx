"use client"

import { useQuery } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import { lazy, Suspense, use, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react"
import { Dialog } from "@/components/ui/dialog"
import type { HomepageVideoFeed } from "@/lib/homepage-media"
import type { ReelThumbnail } from "@/lib/reels"
import { useStorefrontReels } from "@/lib/storefront-reels-query"
import { HomepageReelsHeader } from "./homepage-reels-header"
import { ReelsViewerSkeleton, VideoCarouselSkeleton } from "./reels-loading"
import { ReelsModalContent } from "./reels-modal-content"
import { SocialVideoPreview } from "./social-video-preview"
import { useReelsDesktop } from "./use-reels-desktop"

const HomepageReelsViewer = lazy(
  () => import("./reels-viewer").then(({ ReelsViewer }) => ({ default: ReelsViewer })),
)

function DesktopThumbnails({ locale, thumbnails }: { locale: string; thumbnails: Promise<ReelThumbnail[]> }) {
  return <ReelsViewerSkeleton playlist={{ locale, items: use(thumbnails) }} />
}

function MobileThumbnails({ data, previews, onOpenReel }: {
  data: HomepageVideoFeed | null | undefined
  previews: Promise<HomepageVideoFeed | null>
  onOpenReel: ComponentProps<typeof SocialVideoPreview>["onOpenReel"]
}) {
  const feed = data === undefined ? use(previews) : data
  return feed && <SocialVideoPreview {...feed} onOpenReel={onOpenReel} eager={data !== undefined} />
}

export function DeferredHomepageVideos({ locale, thumbnails, mobilePreviews }: {
  locale: string
  thumbnails: Promise<ReelThumbnail[]>
  mobilePreviews: Promise<HomepageVideoFeed | null>
}) {
  const t = useTranslations("Homepage.media")
  const marker = useRef<HTMLElement>(null)
  const reelsTrigger = useRef<HTMLElement>(null)
  const desktop = useReelsDesktop()
  const [selectedReel, setSelectedReel] = useState<{ id: string; posterUrl: string }>()
  const open = Boolean(selectedReel)
  const [nearViewport, setNearViewport] = useState(false)
  const showDesktopViewer = desktop && nearViewport
  useStorefrontReels(locale, showDesktopViewer || open)

  const { data, isPending, isError, refetch } = useQuery<HomepageVideoFeed | null>({
    queryKey: ["homepage-reels", locale],
    enabled: nearViewport && !desktop,
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/storefront/homepage-videos?locale=${encodeURIComponent(locale)}`, { signal })
      if (!response.ok) throw new Error("Homepage videos unavailable")
      return response.json()
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })

  useLayoutEffect(() => {
    const section = marker.current
    if (!section || window.location.hash) return

    window.history.replaceState(window.history.state, "", `#${section.id}`)
    section.scrollIntoView({ behavior: "instant", block: "start" })
  }, [])

  useEffect(() => {
    const section = marker.current
    if (!desktop || !section) return

    const snapReels = () => {
      const { top, height } = section.getBoundingClientRect()
      const scrolled = -top
      if (scrolled <= 1 || scrolled >= height / 2) return
      if (document.querySelector('[data-slot="dialog-content"][data-open], [data-slot="sheet-content"][data-open]')) return
      section.scrollIntoView({ block: "start" })
    }

    if ("onscrollend" in document) {
      document.addEventListener("scrollend", snapReels)
      return () => document.removeEventListener("scrollend", snapReels)
    }

    let timer: number | undefined
    const onScroll = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(snapReels, 150)
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("scroll", onScroll)
    }
  }, [desktop])

  useEffect(() => {
    if (!marker.current) return
    if (!("IntersectionObserver" in window)) {
      setNearViewport(true)
      return
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      setNearViewport(true)
    }, { rootMargin: "320px 0px" })
    observer.observe(marker.current)
    return () => observer.disconnect()
  }, [])

  function closeReels() {
    setSelectedReel(undefined)
  }

  function openReel(id: string, trigger: HTMLElement, posterUrl: string) {
    reelsTrigger.current = trigger
    setSelectedReel({ id, posterUrl })
  }

  const desktopPreview = (
    <Suspense fallback={<ReelsViewerSkeleton />}>
      <DesktopThumbnails locale={locale} thumbnails={thumbnails} />
    </Suspense>
  )

  return (
    <section id="home-reels" ref={marker} data-homepage-section tabIndex={-1} aria-labelledby="home-reels-title" className="flex flex-col outline-none md:h-dvh">
      <HomepageReelsHeader />
      <div className="hidden min-h-0 flex-1 overflow-hidden bg-[#140f13] md:block">
        {showDesktopViewer ? (
          <Suspense fallback={desktopPreview}>
            <HomepageReelsViewer locale={locale} mode="embedded" loadingFallback={desktopPreview} />
          </Suspense>
        ) : desktopPreview}
      </div>
      {!desktop && (
        <Dialog open={open} onOpenChange={(next) => { if (!next) closeReels() }}>
          <div className="border-b border-border/40 bg-gradient-to-br from-[#fdf2f2] to-[#fae8e8] md:hidden">
            <Suspense fallback={isPending ? <VideoCarouselSkeleton /> : null}>
              <MobileThumbnails data={data} previews={mobilePreviews} onOpenReel={openReel} />
            </Suspense>
            {isError && (
              <div className="flex items-center gap-2 px-3 text-xs text-muted-foreground">
                <span role="status">{t("videoLoadError")}</span>
                <button type="button" className="min-h-11 text-primary underline underline-offset-2" onClick={() => void refetch()}>{t("retryVideos")}</button>
              </div>
            )}
          </div>
          <ReelsModalContent locale={locale} initialReel={selectedReel?.id} initialPoster={selectedReel?.posterUrl} onExit={closeReels}
            finalFocus={() => reelsTrigger.current?.isConnected ? reelsTrigger.current : marker.current} />
        </Dialog>
      )}
    </section>
  )
}
