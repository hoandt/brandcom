"use client"

import { useQuery } from "@tanstack/react-query"
import dynamic from "next/dynamic"
import { useTranslations } from "next-intl"
import { useEffect, useRef, useState } from "react"
import { Dialog } from "@/components/ui/dialog"
import type { SocialVideoFeedItem } from "@/lib/homepage-media"
import { useStorefrontReels } from "@/lib/storefront-reels-query"
import { ReelsViewerSkeleton, VideoCarouselSkeleton } from "./reels-loading"
import { ReelsModalContent } from "./reels-modal-content"
import { SocialVideoPreview } from "./social-video-preview"
import { useReelsDesktop } from "./use-reels-desktop"

type VideoFeed = { heading: string; items: SocialVideoFeedItem[] }

const HomepageReelsViewer = dynamic(
  () => import("./reels-viewer").then(module => module.ReelsViewer),
  { ssr: false, loading: () => <ReelsViewerSkeleton /> },
)

export function DeferredHomepageVideos({ locale }: { locale: string }) {
  const t = useTranslations("Homepage.media")
  const reels = useTranslations("ReelsPage")
  const marker = useRef<HTMLElement>(null)
  const reelsTrigger = useRef<HTMLElement>(null)
  const desktop = useReelsDesktop()
  const [selectedReel, setSelectedReel] = useState<{ id: string; posterUrl: string }>()
  const open = Boolean(selectedReel)
  const [nearViewport, setNearViewport] = useState(false)
  const showDesktopViewer = desktop && nearViewport
  useStorefrontReels(locale, showDesktopViewer || open)

  const { data, isPending, isError, refetch } = useQuery<VideoFeed | null>({
    queryKey: ["homepage-reels", locale],
    enabled: nearViewport && !desktop && !open,
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/storefront/homepage-videos?locale=${encodeURIComponent(locale)}`, { signal })
      if (!response.ok) throw new Error("Homepage videos unavailable")
      return response.json()
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })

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

  return (
    <section id="home-reels" ref={marker} data-homepage-section tabIndex={-1} aria-label={reels("title")} className="outline-none">
      <div className="hidden h-dvh overflow-hidden bg-[radial-gradient(ellipse_at_50%_0%,#38202d_0%,#1d141b_55%,#140f13_100%)] md:block">
        {showDesktopViewer ? <HomepageReelsViewer locale={locale} mode="embedded" /> : <ReelsViewerSkeleton />}
      </div>
      {!desktop && (
        <Dialog open={open} onOpenChange={(next) => { if (!next) closeReels() }}>
          <div className="border-b border-border/40 bg-gradient-to-br from-[#fdf2f2] to-[#fae8e8] md:hidden">
            {data && <SocialVideoPreview {...data} onOpenReel={openReel} />}
            {isPending && <VideoCarouselSkeleton />}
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
