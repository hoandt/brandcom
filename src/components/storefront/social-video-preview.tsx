"use client"

import { useMemo, type KeyboardEvent } from "react"
import Image from "next/image"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Play, ShoppingBag } from "lucide-react"
import type { SocialVideoFeedItem } from "@/lib/homepage-media"
import styles from "./social-video-preview.module.css"
import { useLoopingVideoCarousel, wrapVideoIndex } from "./use-looping-video-carousel"
import { useReelThumbnailBatches } from "./use-reel-thumbnail-batches"

const mediaGrade = "[filter:saturate(.88)_sepia(.08)_contrast(.97)_brightness(1.025)]"
const cornerIcon = "pointer-events-none absolute top-2 right-2 grid size-7 place-items-center rounded-full border border-white/70 bg-black/25 text-white backdrop-blur-[2px]"
const mediaFocus = "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
const navigationButton = "grid size-11 shrink-0 place-items-center rounded-full text-[#684e59] focus-visible:outline-2 focus-visible:outline-offset-2"
const overlayAction = `${styles.overlayAction} rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`

export function SocialVideoPreview({ items, heading, onOpenReel, eager = true }: {
  items: SocialVideoFeedItem[]
  heading: string
  onOpenReel: (id: string, trigger: HTMLElement, posterUrl: string) => void
  eager?: boolean
}) {
  const t = useTranslations("Homepage.media")
  const { track, centered, padding, thumbnailIndex, move, startBrowsing } = useLoopingVideoCarousel(items.length)
  const posters = useMemo(() => items.map(({ posterUrl }) => posterUrl), [items])
  const { showsPoster } = useReelThumbnailBatches(posters, wrapVideoIndex(thumbnailIndex, items.length))

  function handleArrowKey(event: KeyboardEvent<HTMLUListElement>) {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    event.preventDefault()
    move(event.key === "ArrowLeft" ? -1 : 1)
  }

  return (
    <section id="storefront-social-heading" aria-label={heading} className="scroll-mt-20">
      <div className={`${styles.carousel} relative`}>
        <ul
          ref={track}
          id="storefront-social-videos"
          tabIndex={0}
          aria-label={heading}
          onKeyDown={handleArrowKey}
          onPointerDown={startBrowsing}
          onWheel={startBrowsing}
          onFocusCapture={startBrowsing}
          className={`${styles.track} grid snap-x snap-mandatory grid-flow-col overflow-x-auto overscroll-x-contain pb-2 [scrollbar-width:none] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-safe:scroll-smooth`}
        >
          {Array.from({ length: items.length + padding * 2 }, (_, slot) => {
            const index = wrapVideoIndex(slot - padding, items.length)
            const clip = items[index]
            const reelId = clip.reelId
            const isPreviewCopy = slot < padding || slot >= padding + items.length
            const offset = slot - centered
            const isCentered = offset === 0
            return (
              <li
                key={slot}
                className={`${styles.slide} min-w-0 snap-center`}
                aria-hidden={isPreviewCopy || undefined}
                onMouseDown={isPreviewCopy ? (event) => event.preventDefault() : undefined}
                data-centered={isCentered}
                data-distance={Math.min(2, Math.abs(offset))}
                data-side={offset < 0 ? "left" : offset > 0 ? "right" : undefined}
              >
                <div className={`${styles.frame} relative overflow-hidden bg-[#e9dedb]`}>
                  {showsPoster(index) && <Image
                    src={clip.posterUrl}
                    alt=""
                    fill
                    loading={eager && Math.abs(offset) <= 1 ? "eager" : "lazy"}
                    fetchPriority={isCentered ? "high" : undefined}
                    unoptimized
                    sizes="(max-width: 767px) min(calc((100vw - 2.5rem) / 3), 10.5rem), clamp(13.5rem, 22vw, 32rem)"
                    className={`object-cover object-[center_42%] ${mediaGrade}`}
                  />}
                  {reelId ? (
                    <button
                      type="button"
                      tabIndex={isPreviewCopy ? -1 : undefined}
                      aria-haspopup="dialog"
                      aria-label={t(clip.videoUrl ? "playVideo" : "selectVideo", { title: clip.title })}
                      className={`absolute inset-0 ${mediaFocus}`}
                      onClick={(event) => onOpenReel(reelId, (isPreviewCopy && track.current) || event.currentTarget, clip.posterUrl)}
                    >
                      <span className={cornerIcon}>
                        <Play className="size-3" strokeWidth={1.5} aria-hidden />
                      </span>
                    </button>
                  ) : (
                    <a
                      href={clip.socialUrl || clip.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      tabIndex={isPreviewCopy ? -1 : undefined}
                      aria-label={t("openVideo", { title: clip.title })}
                      className={`absolute inset-0 ${mediaFocus}`}
                    >
                      <span className={cornerIcon}>
                        <ArrowUpRight className="size-3.5" strokeWidth={1.35} aria-hidden />
                      </span>
                    </a>
                  )}
                  {!isCentered && (
                    <span aria-hidden className={styles.previewTitle}>
                      <span className="line-clamp-2">{clip.shortTitle || clip.title}</span>
                    </span>
                  )}
                  <div className={styles.productOverlay}>
                    {clip.product ? (
                      <Link
                        href={clip.productUrl}
                        tabIndex={isPreviewCopy ? -1 : undefined}
                        prefetch={false}
                        className={`${overlayAction} group flex min-w-0 flex-1 items-center gap-2.5`}
                      >
                        <span className="relative hidden size-12 shrink-0 place-items-center overflow-hidden rounded-sm bg-[#fef2f2] md:grid">
                          {clip.product.image ? (
                            <Image src={clip.product.image} alt="" fill sizes="48px" className="object-cover object-top" />
                          ) : (
                            <ShoppingBag aria-hidden="true" className="size-4 text-primary/65" strokeWidth={1.5} />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          {clip.relatedProduct && <span className="hidden text-[10px] leading-4 text-[#f8dce5] md:block">{t("relatedProduct")}</span>}
                          <span className="line-clamp-2 text-[11px] leading-tight font-medium md:text-[13px] md:leading-4">{clip.product.title}</span>
                          <span className="mt-1 block text-[10px] leading-tight tabular-nums text-[#f8dce5] md:text-xs md:leading-4">{clip.product.price}</span>
                        </span>
                        <ArrowRight aria-hidden="true" className="hidden size-3.5 shrink-0 text-[#f8dce5] motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 md:block" strokeWidth={1.5} />
                      </Link>
                    ) : clip.productUrl ? (
                      <Link href={clip.productUrl} tabIndex={isPreviewCopy ? -1 : undefined} prefetch={false}
                        className={`${overlayAction} flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 text-[13px] leading-4`}>
                        <span className="line-clamp-2">{clip.title}</span>
                        <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.5} />
                      </Link>
                    ) : (
                      <span className="flex-1 text-[13px] leading-4">{clip.title}</span>
                    )}
                    {!isPreviewCopy && clip.videoUrl && clip.socialUrl && (
                      <a
                        href={clip.socialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={t("openVideo", { title: clip.title })}
                        className={`${overlayAction} grid size-11 shrink-0 place-items-center text-[#f8dce5] hover:text-white`}
                      >
                        <ArrowUpRight className="size-3.5" strokeWidth={1.35} aria-hidden />
                      </a>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
        {items.length > 1 && (
          <div className={`${styles.navigation} flex`}>
            <button type="button" aria-label={t("previousVideos")} aria-controls="storefront-social-videos"
              className={navigationButton} onClick={() => move(-1)}>
              <ChevronLeft className="size-4 sm:size-5" strokeWidth={1.35} aria-hidden />
            </button>
            <button type="button" aria-label={t("nextVideos")} aria-controls="storefront-social-videos"
              className={navigationButton} onClick={() => move(1)}>
              <ChevronRight className="size-4 sm:size-5" strokeWidth={1.35} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
