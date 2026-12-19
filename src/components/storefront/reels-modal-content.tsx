"use client"

import { X } from "lucide-react"
import { useTranslations } from "next-intl"
import { lazy, Suspense, useRef } from "react"
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import type { ProductReelsScope } from "@/lib/reels"
import { cn } from "@/lib/utils"
import { ReelsViewerSkeleton } from "./reels-loading"
import styles from "./reels-viewer.module.css"

const FullscreenReelsViewer = lazy(
  () => import("./reels-viewer").then(({ ReelsViewer }) => ({ default: ReelsViewer })),
)

export function ReelsModalContent({ locale, initialReel, initialPoster, productScope, playOnOpen, onExit, onReelChange, finalFocus }: {
  locale: string
  initialReel?: string
  initialPoster?: string
  productScope?: ProductReelsScope
  playOnOpen?: boolean
  onExit: () => void
  onReelChange?: (id: string) => void
  finalFocus: () => HTMLElement | null
}) {
  const t = useTranslations("ReelsPage")
  const exit = useRef<HTMLButtonElement>(null)
  const loadingExit = useRef<HTMLButtonElement>(null)
  const exitLabel = t(productScope ? "exitProductReels" : "exitHomepageReels")

  return (
    <DialogContent data-reels-fullscreen className={cn(styles.fullscreenDialog, "max-w-none border-0 ring-0")}
      showCloseButton={false} finalFocus={finalFocus} initialFocus={() => exit.current ?? loadingExit.current}>
      <DialogTitle className="sr-only">{t(productScope ? "productReelsTitle" : "title")}</DialogTitle>
      <DialogDescription className="sr-only">{t(productScope ? "productReelsDescription" : "homepageReelsDescription")}</DialogDescription>
      {initialReel && (
        <>
          <Suspense fallback={<ReelsViewerSkeleton mode="modal" posterUrl={initialPoster} />}>
            <FullscreenReelsViewer locale={locale} initialReel={initialReel} initialPoster={initialPoster} productScope={productScope} mode="modal" playOnOpen={playOnOpen}
              onExit={onExit} exitRef={exit} onReelChange={onReelChange} />
          </Suspense>
          <button ref={loadingExit} type="button" className={cn(styles.hudButton, styles.loadingExit)} aria-label={exitLabel} onClick={onExit}>
            <X size={19} aria-hidden />
          </button>
        </>
      )}
    </DialogContent>
  )
}
