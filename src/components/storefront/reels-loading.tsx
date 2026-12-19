import { Film } from "lucide-react"
import Image from "next/image"
import { useTranslations } from "next-intl"
import type { ReactNode } from "react"
import type { ReelThumbnail } from "@/lib/reels"
import { cn } from "@/lib/utils"
import { ReelPlaylistPreview } from "./reel-playlist-cover"
import styles from "./reels-viewer.module.css"
import previewStyles from "./social-video-preview.module.css"

function Bone({ className }: { className: string }) {
  return <span aria-hidden className={cn("block rounded-full bg-white/[.13]", className)} />
}

export function ReelsViewerSkeleton({ mode = "embedded", exit, posterUrl, playlist }: {
  mode?: "standalone" | "embedded" | "modal"
  exit?: ReactNode
  posterUrl?: string
  playlist?: { locale: string; items: ReelThumbnail[] }
}) {
  const t = useTranslations("Homepage.media")
  const reels = useTranslations("ReelsPage")
  const poster = posterUrl || playlist?.items[0]?.posterUrl
  const hasPlaylist = Boolean(playlist?.items.length)

  return (
    <section className={cn(styles.viewer, mode === "standalone" && styles.standalone, mode === "modal" && styles.modalViewer)} aria-label={reels("title")} aria-busy="true" data-reels-loading>
      <span className="sr-only" role="status">{t("loadingVideos")}</span>
      <div className={styles.columns}>
        <div aria-hidden={hasPlaylist ? undefined : true} className={styles.desktopPlaylist} data-reels-loading-playlist>
          <div aria-hidden className={`${styles.playlistHeader} ${styles.skeletonPulse}`}>
            <div className={styles.playlistTabRow}>
              <div className={`${styles.playlistTabs} h-11 items-center`}>
                <Bone className="h-2.5 w-10 shrink-0 bg-white/[.24]" />
                <Bone className="h-2.5 w-12 shrink-0" />
                <Bone className="h-2.5 w-11 shrink-0" />
              </div>
            </div>
            <div className={styles.playlistSortBar}>
              <Bone className="h-2 w-11" />
              <div className={cn(styles.playlistSortChips, "gap-3")}>
                <Bone className="h-6 w-20" />
                <Bone className="h-2 w-16" />
                <Bone className="h-2 w-12" />
              </div>
              <div className={styles.playlistSortMenu}><Bone className="h-6 w-20" /></div>
            </div>
          </div>
          {playlist?.items.length ? (
            <ReelPlaylistPreview {...playlist} />
          ) : <div className={`${styles.playlistViewport} min-h-0 overflow-hidden`}>
            <div className={`${styles.playlistGrid} ${styles.skeletonPulse}`}>
              {Array.from({ length: 16 }, (_, index) => (
                <div key={index} className="overflow-hidden rounded-lg border border-border">
                  <div className={`${styles.playlistCover} relative bg-neutral-50/[.055]`}>
                    <Bone className="absolute top-1.5 right-1.5 h-3 w-6" />
                    <div className="absolute inset-x-2 bottom-2 grid gap-1.5">
                      <Bone className="h-2 w-4/5" />
                      <Bone className={index % 2 ? "h-2 w-1/2" : "h-2 w-3/5"} />
                    </div>
                  </div>
                  <div className={`${styles.playlistMetrics} flex items-center justify-between px-2`}>
                    <Bone className="h-2 w-5" />
                    <Bone className="h-2 w-4" />
                  </div>
                </div>
              ))}
            </div>
          </div>}
        </div>
        <div className={styles.stageColumn}>
          <div className={`${styles.stage} ${styles.skeletonStage}`} data-reels-loading-stage>
            {poster && <Image src={poster} alt="" fill unoptimized loading={playlist ? "lazy" : "eager"} fetchPriority="high" className={styles.video} />}
            <div className={styles.hud}>
              {exit ? <div data-reels-loading-exit>{exit}</div> : mode !== "embedded" && <Bone className={`${styles.skeletonExit} size-11 shrink-0`} />}
              <Bone className={`${styles.mobileControl} h-10 w-24`} />
              <div className="ml-auto flex gap-1">
                <Bone className="size-11" />
                <Bone className="size-11" />
                <Bone className={cn("size-11", mode === "standalone" && styles.mobileControl)} />
              </div>
            </div>
            {!poster && (
              <div aria-hidden className="absolute inset-0 grid place-items-center">
                <div className={`${styles.skeletonPulse} grid size-16 place-items-center rounded-full bg-white/[.07] text-white/35`}>
                  <Film size={24} strokeWidth={1.4} />
                </div>
              </div>
            )}
            <div aria-hidden className={`${styles.bottomHud} ${styles.skeletonPulse}`}>
              <div className="grid min-w-0 gap-2">
                <div className={`${styles.mobileControl} flex h-[5.75rem] items-center gap-2 rounded-2xl border border-white/10 bg-black/25 p-2`}>
                  <Bone className="size-9 shrink-0 rounded-lg" />
                  <div className="grid flex-1 gap-2">
                    <Bone className="h-2.5 w-4/5" />
                    <Bone className="h-2 w-1/2" />
                  </div>
                  <Bone className="h-8 w-10 shrink-0" />
                </div>
                <Bone className="h-2.5 w-2/3" />
              </div>
              <div className="grid gap-1">
                <Bone className="size-11" />
                <Bone className="size-11" />
                <Bone className={`${styles.mobileControl} size-11`} />
              </div>
            </div>
            <div aria-hidden className={`${styles.scrubber} grid h-11 items-center`}>
              <Bone className="h-[3px] w-full" />
            </div>
          </div>
          <div aria-hidden className={`${styles.desktopNavigation} ${styles.skeletonPulse}`}>
            <Bone className="size-11" />
            <Bone className="size-11" />
          </div>
        </div>
        <div aria-hidden className={styles.desktopBuyBox} data-reels-loading-products>
          <div className="px-3 pt-3 pb-2 text-sm font-semibold">{reels("taggedProducts")}</div>
          <div className={`${styles.skeletonPulse} min-h-0 space-y-4 overflow-hidden p-3 pt-1`}>
            <div className="flex items-start gap-3">
              <Bone className="size-[72px] shrink-0 rounded-md bg-primary/10" />
              <div className="flex-1 space-y-2 pt-1">
                <Bone className="h-3 w-4/5 bg-primary/10" />
                <Bone className="h-2 w-1/2 bg-primary/10" />
                <Bone className="h-3 w-1/3 bg-primary/15" />
              </div>
            </div>
            {Array.from({ length: 2 }, (_, index) => (
              <div key={index} className="space-y-2">
                <Bone className="h-2.5 w-12 bg-primary/10" />
                <div className="flex gap-2">
                  <Bone className="h-11 w-14 bg-primary/10" />
                  <Bone className="h-11 w-14 bg-primary/[.07]" />
                </div>
              </div>
            ))}
            <div className="flex h-11 items-center justify-between">
              <Bone className="h-2.5 w-14 bg-primary/10" />
              <Bone className="h-11 w-24 bg-primary/[.07]" />
            </div>
          </div>
          <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-border p-3">
            <Bone className="h-11 rounded-lg bg-primary/[.07]" />
            <Bone className="h-11 rounded-lg bg-primary/15" />
          </div>
        </div>
      </div>
    </section>
  )
}

export function VideoCarouselSkeleton() {
  const t = useTranslations("Homepage.media")

  return (
    <section aria-label={t("socialVideos")} aria-busy="true" className={previewStyles.carousel} data-reel-previews-loading>
      <span className="sr-only" role="status">{t("loadingVideos")}</span>
      <div aria-hidden className={`${previewStyles.previewSkeleton} pb-2`}>
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className={`${previewStyles.frame} ${previewStyles.previewSkeletonFrame} ${styles.skeletonPulse}`}>
            <Bone className="absolute top-2 right-2 size-7 bg-white/40" />
            <div className="absolute inset-x-1.5 bottom-2 grid gap-1.5">
              <Bone className="h-2 w-4/5 bg-white/60" />
              <Bone className={cn("h-2 bg-white/40", index === 2 ? "w-1/2" : "w-2/3")} />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
