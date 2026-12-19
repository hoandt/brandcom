"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent, type RefObject } from "react";
import Image from "next/image";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Maximize, MoveHorizontal, Play, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ReelsModalContent } from "@/components/storefront/reels-modal-content";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { ProductReelVideo, ReelProduct } from "@/lib/reels";
import { cn } from "@/lib/utils";
import { desktopVideoVolume } from "@/stores/reel-playback-store";
import styles from "./product-gallery.module.css";
import { VideoPlaybackControls } from "./video-playback-controls";

type GalleryImage = { url: string; alt?: string | null };
export type GalleryVideo = ProductReelVideo;
type VideoSoundPreference = "on" | "off" | null;
type VideoSound = {
  preference: VideoSoundPreference;
  onPreferenceChange: (preference: VideoSoundPreference) => void;
};

const imageSizes = "(min-width: 1024px) min(34rem, 46vw), 100vw";
const mediaFrame = "relative w-full overflow-hidden";
const zoomFocus = "cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary";
const videoSwipeHintKey = "auria-product-video-swipe-hint";
const warmPreviewVideo = "/videos/auria-edit/vong-lo-thong-hoi-mieng-dan-loc-xoay.mp4";
let videoSwipeHintSeen = false;

function claimVideoSwipeHint() {
  if (videoSwipeHintSeen) return false;
  videoSwipeHintSeen = true;
  try {
    if (sessionStorage.getItem(videoSwipeHintKey)) return false;
    sessionStorage.setItem(videoSwipeHintKey, "1");
  } catch {
    // Keep the hint one-time for this page even if browser storage is unavailable.
  }
  return true;
}

function swipeDirection(origin: { x: number; y: number }, x: number, y: number, axis: "horizontal" | "vertical" = "horizontal") {
  const horizontal = x - origin.x;
  const vertical = y - origin.y;
  const [distance, crossAxis] = axis === "horizontal" ? [horizontal, vertical] : [vertical, horizontal];
  if (Math.abs(distance) < 35 || Math.abs(distance) <= Math.abs(crossAxis)) return 0;
  return distance < 0 ? 1 : -1;
}

function videoFrameSource(url: string) {
  return url.includes("#") ? url : `${url}#t=0.001`;
}

function ReelThumbnail({ video: { url, poster }, sizes }: { video: GalleryVideo; sizes: string }) {
  const preview = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = preview.current;
    if (!element) return;

    const source = videoFrameSource(url);
    // Only fetch previews for thumbnails that scroll into view.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      if (element.getAttribute("src") !== source) element.src = source;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [url, poster]);

  const className = cn("pointer-events-none object-cover", url === warmPreviewVideo && styles.warmPreview);
  return poster ? (
    <Image src={poster} alt="" fill unoptimized sizes={sizes} className={className} />
  ) : (
    <video ref={preview} aria-hidden="true" muted playsInline preload="metadata" className={cn("absolute inset-0 size-full", className)} />
  );
}

function GalleryPlayer({ video, fallbackPoster, playbackSuspended, sound, mode, onOpenReel, onEnded, fullscreenContainer }: {
  video: GalleryVideo;
  fallbackPoster?: string;
  playbackSuspended: boolean;
  sound: VideoSound;
  mode: "desktop" | "inline";
  onOpenReel?: () => void;
  onEnded?: () => void;
  fullscreenContainer?: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations("ProductOffer");
  const player = useRef<HTMLVideoElement>(null);
  const attemptedAutoplay = useRef(false);
  const pausedByUser = useRef(false);
  const [failed, setFailed] = useState(false);
  const tone = video.url === warmPreviewVideo && styles.warmPreview;
  const desktop = mode === "desktop";
  const fit = desktop ? "object-cover" : "object-contain";

  useEffect(() => {
    const element = player.current;
    if (!element || failed) return;
    if (desktop) element.volume = desktopVideoVolume;

    let inView = false;
    let autoplayTimer: number | undefined;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

    function cancelAutoplay() {
      window.clearTimeout(autoplayTimer);
      autoplayTimer = undefined;
    }

    const startAutoplay = () => {
      void element.play().catch((error: unknown) => {
        if (!inView || document.hidden || motion.matches || pausedByUser.current) return;
        if (!(error instanceof DOMException && error.name === "NotAllowedError") || element.muted || !element.isConnected) return;
        element.muted = true;
        void element.play().catch(() => undefined);
      });
    };

    const syncPlayback = () => {
      if (playbackSuspended || !inView || document.hidden) {
        cancelAutoplay();
        element.pause();
      } else if (motion.matches) {
        cancelAutoplay();
      } else if (desktop) {
        if (!pausedByUser.current && element.paused && !element.ended) startAutoplay();
      } else if (!attemptedAutoplay.current) {
        autoplayTimer ??= window.setTimeout(() => {
          autoplayTimer = undefined;
          if (attemptedAutoplay.current || document.hidden || motion.matches) return;
          attemptedAutoplay.current = true;
          startAutoplay();
        }, 3000);
      }
    };

    const visibilityThreshold = 0.35;
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= visibilityThreshold;
      syncPlayback();
    }, { threshold: visibilityThreshold });
    observer.observe(element);
    document.addEventListener("visibilitychange", syncPlayback);
    motion.addEventListener("change", syncPlayback);

    if (playbackSuspended) element.pause();

    return () => {
      inView = false;
      cancelAutoplay();
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncPlayback);
      motion.removeEventListener("change", syncPlayback);
      element.pause();
    };
  }, [desktop, failed, playbackSuspended]);

  function playFromInteraction() {
    const element = player.current;
    if (!element || playbackSuspended) return;
    if (!desktop && sound.preference !== "off") {
      element.muted = false;
      sound.onPreferenceChange("on");
    }
    if (element.paused || element.ended) {
      pausedByUser.current = false;
      attemptedAutoplay.current = true;
      void element.play().catch(() => undefined);
    }
  }

  function pauseFromInteraction() {
    pausedByUser.current = true;
    player.current?.pause();
  }

  if (failed) {
    const poster = video.poster || fallbackPoster;
    return (
      <div data-pdp-media-swipe className="relative size-full">
        {poster && <Image src={poster} alt="" fill unoptimized sizes={imageSizes} className={cn("pointer-events-none", fit, tone)} />}
        <p role="status" className="absolute inset-x-3 bottom-3 m-0 rounded-md bg-background/95 px-3 py-2 text-center text-sm text-foreground">
          {t("videoUnavailable")}
        </p>
      </div>
    );
  }

  return (
    <div data-pdp-media-swipe className="relative size-full">
      <video
        ref={player}
        src={video.poster ? video.url : videoFrameSource(video.url)}
        poster={video.poster}
        aria-label={video.title}
        muted={sound.preference !== "on"}
        playsInline
        preload={playbackSuspended ? "none" : "metadata"}
        className={cn("block size-full", fit, tone)}
        onClick={onOpenReel ?? (() => {
          if (desktop && player.current?.paused === false) pauseFromInteraction();
          else playFromInteraction();
        })}
        onPlay={() => { attemptedAutoplay.current = true; }}
        onEnded={onEnded}
        onError={() => setFailed(true)}
      />
      <VideoPlaybackControls player={player} onPlay={playFromInteraction} onPause={pauseFromInteraction}
        onPlayOverlay={onOpenReel ?? playFromInteraction} fullscreenContainer={fullscreenContainer}
        onMuteChange={(muted) => sound.onPreferenceChange(muted ? "off" : "on")} />
    </div>
  );
}

export function DesktopVideoGallery({ videos, fallbackPoster, playbackSuspended }: {
  videos: GalleryVideo[];
  fallbackPoster?: string;
  playbackSuspended: boolean;
}) {
  const t = useTranslations("ProductOffer");
  const viewportId = useId();
  const gallery = useRef<HTMLElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const viewportHeight = useRef(0);
  const activeIndex = useRef(0);
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const suppressVideoClick = useRef(false);
  const [index, setIndex] = useState(0);
  const [soundPreference, setSoundPreference] = useState<VideoSoundPreference>(null);
  const hasNavigation = videos.length > 1;
  const navigationClass = "grid size-10 place-items-center rounded-full border border-white/35 bg-foreground/60 text-white shadow-sm hover:bg-foreground/80 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-60";

  useEffect(() => {
    const element = viewport.current;
    if (!element || !hasNavigation) return;

    const alignActiveVideo = () => {
      const height = element.clientHeight;
      if (height === viewportHeight.current || height === 0) return;
      viewportHeight.current = height;
      element.scrollTo({ top: activeIndex.current * height, behavior: "instant" });
    };
    alignActiveVideo();
    const observer = new ResizeObserver(alignActiveVideo);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasNavigation]);

  function move(step: number) {
    const element = viewport.current;
    const next = index + step;
    if (!element || next < 0 || next >= videos.length) return;
    element.scrollTo({ top: next * element.clientHeight });
  }

  function playNext() {
    if (playbackSuspended || document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    move(1);
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    suppressVideoClick.current = false;
    if (event.pointerType !== "mouse" || !event.isPrimary || event.button !== 0 || document.fullscreenElement) return;
    if (event.target instanceof Element && event.target.closest("[data-pdp-video-controls]")) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current;
    drag.current = null;
    if (origin?.pointerId !== event.pointerId) return;
    const step = swipeDirection(origin, event.clientX, event.clientY, "vertical");
    if (step) {
      suppressVideoClick.current = true;
      move(step);
    }
  }

  return (
    <section ref={gallery} className={cn(styles.desktopVideoGallery, styles.mediaBorder)} aria-label={t("videoGallery")} data-pdp-video-gallery>
      <div
        ref={viewport}
        id={viewportId}
        className={cn("h-full w-full", hasNavigation
          ? "snap-y snap-mandatory overflow-x-hidden overflow-y-auto focus-visible:outline-2 focus-visible:outline-primary motion-safe:scroll-smooth [scrollbar-width:none]"
          : "overflow-hidden")}
        tabIndex={hasNavigation ? 0 : undefined}
        role={hasNavigation ? "group" : undefined}
        aria-label={hasNavigation ? t("videoVerticalNavigation") : undefined}
        onScroll={hasNavigation ? (event) => {
          const { scrollTop, clientHeight } = event.currentTarget;
          if (clientHeight > 0 && clientHeight === viewportHeight.current) {
            const next = Math.min(videos.length - 1, Math.max(0, Math.round(scrollTop / clientHeight)));
            activeIndex.current = next;
            setIndex(next);
          }
        } : undefined}
        onKeyDown={hasNavigation ? (event) => {
          if (event.target !== event.currentTarget || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
          event.preventDefault();
          move(event.key === "ArrowUp" ? -1 : 1);
        } : undefined}
        onPointerDown={hasNavigation ? startDrag : undefined}
        onPointerUp={hasNavigation ? endDrag : undefined}
        onClickCapture={(event) => {
          if (suppressVideoClick.current && event.target instanceof HTMLVideoElement) event.stopPropagation();
        }}
        onPointerLeave={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        {videos.map((video, videoIndex) => {
          const active = index === videoIndex;
          return (
            <div key={video.url} className="relative h-full w-full snap-start snap-always overflow-hidden touch-pan-y" aria-hidden={!active}>
              {active ? (
                <GalleryPlayer
                  video={video}
                  fallbackPoster={fallbackPoster}
                  playbackSuspended={playbackSuspended}
                  sound={{ preference: soundPreference, onPreferenceChange: setSoundPreference }}
                  mode="desktop"
                  fullscreenContainer={gallery}
                  onEnded={videoIndex + 1 < videos.length ? playNext : undefined}
                />
              ) : (
                <ReelThumbnail video={video} sizes={imageSizes} />
              )}
            </div>
          );
        })}
      </div>
      {hasNavigation && (
        <div className="absolute top-1/2 right-4 z-10 grid -translate-y-1/2 justify-items-center gap-2">
          <button type="button" aria-label={t("previousVideo")} aria-controls={viewportId} disabled={index === 0}
            className={navigationClass}
            onClick={() => move(-1)}>
            <ChevronUp className="size-4" aria-hidden="true" />
          </button>
          <span className="rounded-full bg-foreground/65 px-2 py-0.5 text-xs tabular-nums text-white" aria-hidden="true">{index + 1} / {videos.length}</span>
          <button type="button" aria-label={t("nextVideo")} aria-controls={viewportId} disabled={index === videos.length - 1}
            className={navigationClass}
            onClick={() => move(1)}>
            <ChevronDown className="size-4" aria-hidden="true" />
          </button>
          <span className="sr-only" aria-live="polite">{videos[index].title}</span>
        </div>
      )}
    </section>
  );
}

export function DesktopPhotoPreviews({ photos, onZoom }: {
  photos: (GalleryImage & { index: number })[];
  onZoom: (index: number) => void;
}) {
  const t = useTranslations("ProductOffer");

  return (
    <div className={styles.desktopPhotoRail}>
      <div className={styles.desktopPhotoTiles} role="group" aria-label={t("photoThumbnails")} data-pdp-featured-photos>
        {photos.map(({ url, index }) => (
          <button
            key={index}
            type="button"
            className={cn(
              mediaFrame,
              zoomFocus,
              "rounded-[10px] border border-primary/15 bg-white p-1.5 shadow-[0_2px_10px_-4px_rgba(44,24,34,0.16)] transition-all hover:border-primary/35",
            )}
            aria-label={t("zoomPhoto", { index: index + 1 })}
            onClick={() => onZoom(index)}
          >
            <span className="relative block h-full w-full overflow-hidden rounded-[6px] bg-white">
              <Image src={url} alt="" fill sizes="256px" className="object-cover object-top transition-transform duration-200 hover:scale-[1.02]" />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function MobilePhotoViewer({ images, name, index, onIndexChange, trigger }: {
  images: GalleryImage[];
  name: string;
  index: number;
  onIndexChange: (index: number) => void;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations("ProductOffer");
  const viewportId = useId();
  const viewport = useRef<HTMLDivElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const openingIndex = useRef(index);
  const mediaCount = images.length;
  const controlClass = "grid size-11 place-items-center rounded-full bg-black/65 text-white focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40";

  const attachViewport = useCallback((element: HTMLDivElement | null) => {
    viewport.current = element;
    if (element) element.scrollTop = openingIndex.current * element.clientHeight;
  }, []);

  function move(step: number) {
    const element = viewport.current;
    const next = index + step;
    if (element && next >= 0 && next < mediaCount) element.scrollTo({ top: next * element.clientHeight });
  }

  return (
    <DialogContent
      data-pdp-mobile-media-viewer
      className="inset-0 z-[100] block h-dvh w-full max-w-none translate-x-0 translate-y-0 overflow-hidden rounded-none border-0 bg-black p-0 text-white shadow-none sm:max-w-none data-open:animate-none data-closed:animate-none"
      showCloseButton={false}
      initialFocus={closeButton}
      finalFocus={trigger}
      onKeyDown={(event) => {
        if (event.target instanceof HTMLInputElement || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        move(event.key === "ArrowUp" ? -1 : 1);
      }}
    >
      <DialogTitle className="sr-only">{t("gallery")}</DialogTitle>
      <div
        ref={attachViewport}
        id={viewportId}
        data-pdp-fullscreen-track
        className="h-full snap-y snap-mandatory overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-width:none]"
        onScroll={(event) => {
          const { scrollTop, clientHeight } = event.currentTarget;
          if (!clientHeight) return;
          const next = Math.max(0, Math.min(mediaCount - 1, Math.round(scrollTop / clientHeight)));
          if (next !== index) onIndexChange(next);
        }}
      >
        {images.map((image, position) => (
          <div key={`${position}:${image.url}`} aria-hidden={position !== index} className="relative h-full w-full snap-start snap-always overflow-hidden">
            <Image src={image.url} alt={image.alt || name} fill sizes="100vw" className="pointer-events-none object-contain" />
          </div>
        ))}
      </div>
      <DialogClose ref={closeButton} className={cn("absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3 z-10", controlClass)} aria-label={t("exitVideoFullscreen")}>
        <X className="size-5" aria-hidden="true" />
      </DialogClose>
      {mediaCount > 1 && (
        <div className="absolute top-1/2 right-3 z-10 grid -translate-y-1/2 justify-items-center gap-1.5">
          <button type="button" aria-label={t("previousPhoto")} aria-controls={viewportId} disabled={index === 0} className={controlClass} onClick={() => move(-1)}>
            <ChevronUp className="size-5" aria-hidden="true" />
          </button>
          <span aria-hidden="true" className="rounded-full bg-black/65 px-2 py-0.5 text-xs tabular-nums">{index + 1} / {mediaCount}</span>
          <button type="button" aria-label={t("nextPhoto")} aria-controls={viewportId} disabled={index === mediaCount - 1} className={controlClass} onClick={() => move(1)}>
            <ChevronDown className="size-5" aria-hidden="true" />
          </button>
          <span className="sr-only" aria-live="polite">{t("showPhoto", { index: index + 1 })}</span>
        </div>
      )}
    </DialogContent>
  );
}

type ProductGalleryProps = {
  images: GalleryImage[];
  videos: GalleryVideo[];
  videoThumbnails?: GalleryVideo[];
  reelProduct: ReelProduct;
  name: string;
  isDesktop: boolean;
  index?: number;
  onIndexChange: (index: number) => void;
  onZoom: (index: number) => void;
  playbackSuspended: boolean;
};

export function ProductGallery({ images, videos, videoThumbnails, reelProduct, name, isDesktop, index, onIndexChange, onZoom, playbackSuspended }: ProductGalleryProps) {
  if (images.length === 0 && !videoThumbnails?.length && (isDesktop || videos.length === 0)) return null;

  return (
    <MediaGallery
      key={isDesktop ? "desktop" : "mobile"}
      images={images}
      videos={isDesktop ? [] : videos}
      videoThumbnails={videoThumbnails}
      reelProduct={reelProduct}
      name={name}
      isDesktop={isDesktop}
      index={isDesktop && index !== undefined ? index - videos.length : index}
      onIndexChange={isDesktop ? (photoIndex) => onIndexChange(videos.length + photoIndex) : onIndexChange}
      onZoom={onZoom}
      playbackSuspended={playbackSuspended}
    />
  );
}

function MediaGallery({ images, videos, videoThumbnails, reelProduct, name, isDesktop, index, onIndexChange, onZoom, playbackSuspended }: ProductGalleryProps) {
  const t = useTranslations("ProductOffer");
  const locale = useLocale();
  const previewId = useId();
  const frame = useRef<HTMLDivElement>(null);
  const thumbnails = useRef<HTMLDivElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const reelTrigger = useRef<HTMLButtonElement>(null);
  const swipeStart = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const suppressSwipeClick = useRef(false);
  const [fullscreenReel, setFullscreenReel] = useState<string>();
  const [photoOpen, setPhotoOpen] = useState(false);
  const fullscreenOpen = Boolean(fullscreenReel || photoOpen);
  const reels = videoThumbnails ?? videos;
  const productScope = useMemo(() => ({ product: reelProduct, videos: reels }), [reelProduct, reels]);
  const [soundPreference, setSoundPreference] = useState<VideoSoundPreference>(null);
  const [showSwipeHint, setShowSwipeHint] = useState(false);
  const mediaCount = videos.length + images.length;
  const currentIndex = index !== undefined && index >= 0 && index < mediaCount ? index : 0;
  const currentImageIndex = currentIndex - videos.length;
  const currentImage = images[currentImageIndex];
  const currentVideo = videos[currentIndex];
  const hasNavigation = mediaCount > 1;
  const hasPreview = mediaCount > 0;
  const canOpenFullscreen = !isDesktop && hasPreview;
  const showVideoSwipeHint = Boolean(currentVideo && hasNavigation && !playbackSuspended && !fullscreenOpen);
  const poster = images[0]?.url;
  const sound = { preference: soundPreference, onPreferenceChange: setSoundPreference };
  const videoPreviews = reels.map((video, index) => ({
    index,
    key: `video:${video.url}`,
    label: t("showVideo", { title: video.title }),
    video,
  }));
  const imagePreviews = images.map((image, index) => ({
    index: videos.length + index,
    key: `photo:${image.url}:${index}`,
    src: image.url,
    label: t("showPhoto", { index: index + 1 }),
  }));
  const previews = videoThumbnails
    ? [...imagePreviews.slice(0, 1), ...videoPreviews, ...imagePreviews.slice(1)]
    : [...videoPreviews, ...imagePreviews];
  const showThumbnails = previews.length > 1 || Boolean(videoThumbnails?.length);
  const hasRail = hasPreview && showThumbnails;

  const syncReel = useCallback((id: string) => {
    const videoIndex = videos.findIndex((video) => video.id === id);
    if (videoIndex >= 0) onIndexChange(videoIndex);
  }, [onIndexChange, videos]);

  function setFullscreenOpen(open: boolean) {
    if (open && currentVideo) setFullscreenReel(currentVideo.id);
    else setFullscreenReel(undefined);
    setPhotoOpen(open && !currentVideo);
  }

  function select(index: number) {
    setShowSwipeHint(false);
    onIndexChange(index);
  }

  function change(step: number) {
    select((currentIndex + step + mediaCount) % mediaCount);
  }

  function startSwipe(event: PointerEvent<HTMLDivElement>) {
    suppressSwipeClick.current = false;
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
    if (!event.target.closest("[data-pdp-media-swipe], [data-pdp-zoom-photo]") ||
      event.target.closest("[data-pdp-video-controls]")) return;
    swipeStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    event.target.setPointerCapture(event.pointerId);
  }

  function endSwipe(event: PointerEvent<HTMLDivElement>) {
    const origin = swipeStart.current;
    swipeStart.current = null;
    if (origin?.pointerId !== event.pointerId) return;
    const step = swipeDirection(origin, event.clientX, event.clientY);
    if (step) {
      suppressSwipeClick.current = true;
      change(step);
    }
  }

  useEffect(() => {
    if (!showVideoSwipeHint || !frame.current) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < 0.35) return;
      observer.disconnect();
      if (claimVideoSwipeHint()) setShowSwipeHint(true);
    }, { threshold: 0.35 });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [showVideoSwipeHint]);

  useEffect(() => {
    if (!showSwipeHint) return;
    const dismissal = window.setTimeout(() => setShowSwipeHint(false), 3600);
    return () => window.clearTimeout(dismissal);
  }, [showSwipeHint]);

  useEffect(() => {
    const strip = thumbnails.current;
    const selected = strip?.querySelector('[aria-current="true"]');
    if (!strip || !selected) return;

    const clip = strip.getBoundingClientRect();
    const item = selected.getBoundingClientRect();
    if (isDesktop) {
      if (item.top < clip.top) strip.scrollBy({ top: item.top - clip.top });
      else if (item.bottom > clip.bottom) strip.scrollBy({ top: item.bottom - clip.bottom });
    } else {
      if (item.left < clip.left) strip.scrollBy({ left: item.left - clip.left });
      else if (item.right > clip.right) strip.scrollBy({ left: item.right - clip.right });
    }
  }, [currentIndex, isDesktop]);

  function navigationButton(step: -1 | 1) {
    const Icon = step < 0 ? ChevronLeft : ChevronRight;
    const label = videos.length
      ? (step < 0 ? "previousMedia" : "nextMedia")
      : (step < 0 ? "previousPhoto" : "nextPhoto");

    return (
      <button
        type="button"
        aria-label={t(label)}
        aria-controls={previewId}
        className={cn(
          "size-11 place-items-center rounded-full text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-primary",
          "pointer-events-none absolute top-1/2 z-10 hidden -translate-y-1/2 border border-border/70 bg-background/90 opacity-0 shadow-sm group-hover/photo-preview:pointer-events-auto group-hover/photo-preview:opacity-100 hover:bg-background focus-visible:pointer-events-auto focus-visible:opacity-100 motion-safe:transition-opacity motion-safe:duration-150 lg:grid",
          step < 0 ? "left-3" : "right-3",
        )}
        onClick={() => change(step)}
      >
        <Icon className="size-5" aria-hidden="true" />
      </button>
    );
  }

  const gallery = (
    <section className={cn("w-full min-w-0", hasRail && styles.withRail, !videos.length && "lg:pt-4")} aria-label={t(reels.length ? "galleryWithVideo" : "gallery")}>
      <div
        ref={frame}
        id={previewId}
        data-pdp-gallery-preview
        hidden={!hasPreview}
        className={cn(
          mediaFrame,
          currentVideo
            ? "aspect-[9/16] bg-black lg:aspect-square"
            : cn(styles.mediaBorder, styles.photoPreview, "group/photo-preview bg-background"),
          hasRail && styles.preview,
          hasNavigation && styles.inlineSwipe,
        )}
        onPointerDown={hasNavigation ? startSwipe : undefined}
        onPointerUp={hasNavigation ? endSwipe : undefined}
        onPointerCancel={() => { swipeStart.current = null; }}
        onClickCapture={(event) => {
          if (!suppressSwipeClick.current || event.detail === 0) return;
          suppressSwipeClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {currentVideo && (
          <GalleryPlayer key={currentVideo.url} video={currentVideo} fallbackPoster={poster}
            playbackSuspended={playbackSuspended || fullscreenOpen} sound={sound} mode="inline"
            onOpenReel={() => setFullscreenOpen(true)} />
        )}
        {canOpenFullscreen && (
          <DialogTrigger ref={expandButton} aria-label={t("openGalleryFullscreen")}
            className="absolute top-3 right-3 z-10 grid size-11 place-items-center rounded-full bg-black/65 text-white focus-visible:outline-2 focus-visible:outline-white">
            <Maximize className="size-5" aria-hidden="true" />
          </DialogTrigger>
        )}
        {showVideoSwipeHint && showSwipeHint && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-3 left-3 flex w-max max-w-[calc(100%_-_5rem)] items-center gap-2 rounded-full bg-background/95 px-3 py-1.5 text-xs font-medium text-foreground shadow-sm"
          >
            <MoveHorizontal className={cn("size-4 shrink-0 text-muted-foreground", styles.swipeHintIcon)} />
            {t("swipeMedia")}
          </div>
        )}
        {currentImage && (
          <button
            type="button"
            data-pdp-zoom-photo
            onClick={() => isDesktop ? onZoom(currentImageIndex) : setFullscreenOpen(true)}
            onKeyDown={(event) => {
              if (!hasNavigation || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
              event.preventDefault();
              change(event.key === "ArrowLeft" ? -1 : 1);
            }}
            aria-label={t("zoomPhoto", { index: currentImageIndex + 1 })}
            className={cn("absolute inset-0 w-full", zoomFocus)}
          >
            <Image
              src={currentImage.url}
              alt={currentImage.alt || name}
              fill
              priority={currentIndex === 0}
              sizes={imageSizes}
              className="pointer-events-none h-full w-full object-cover lg:object-contain"
            />
          </button>
        )}
        {currentImage && imagePreviews.length > 1 && (
          <>
            {navigationButton(-1)}
            {navigationButton(1)}
            <div
              role="group"
              aria-label={t("photoPagination")}
              data-pdp-photo-dots
              className="absolute bottom-3 left-1/2 z-10 flex w-max max-w-[calc(100%_-_1.5rem)] -translate-x-1/2 flex-wrap justify-center rounded-full bg-foreground/50 px-1"
            >
              {imagePreviews.map((photo) => (
                <button
                  key={photo.key}
                  type="button"
                  aria-label={photo.label}
                  aria-controls={previewId}
                  aria-current={photo.index === currentIndex}
                  className="group grid size-6 shrink-0 cursor-pointer place-items-center rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
                  onClick={() => select(photo.index)}
                >
                  <span aria-hidden="true" className={cn(
                    "h-1.5 rounded-full motion-safe:transition-all",
                    photo.index === currentIndex ? "w-3 bg-white" : "w-1.5 bg-white/60 group-hover:bg-white",
                  )} />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {showThumbnails && (
        <div role="group" aria-label={t(reels.length ? "galleryThumbnails" : "photoThumbnails")} data-pdp-thumbnail-rail className={cn("mt-2 min-w-0", hasRail && styles.rail)}>
          <div ref={thumbnails} className={cn("flex gap-2 overflow-x-auto overscroll-x-contain py-0.5 [scrollbar-width:none]", styles.thumbnails)}>
            {previews.map((preview) => {
              const opensReel = Boolean(videoThumbnails) && "video" in preview;
              const selected = !opensReel && preview.index === currentIndex;

              return (
                <button
                  key={preview.key}
                  type="button"
                  aria-label={preview.label}
                  aria-haspopup={opensReel ? "dialog" : undefined}
                  aria-controls={opensReel ? undefined : previewId}
                  aria-current={opensReel ? undefined : selected}
                  className={cn(
                    "relative grid h-14 w-[4.5rem] shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-primary sm:size-16",
                    hasRail && "lg:aspect-[3/4] lg:h-auto lg:w-full",
                    selected ? "border-primary/75" : "border-border hover:border-foreground/35"
                  )}
                  onClick={(event) => {
                    if (opensReel) {
                      reelTrigger.current = event.currentTarget;
                      setFullscreenReel(preview.video.id);
                    } else {
                      select(preview.index);
                    }
                  }}
                >
                  {"video" in preview ? (
                    <>
                      <ReelThumbnail video={preview.video} sizes="(min-width: 1024px) 76px, (min-width: 640px) 64px, 72px" />
                      <span aria-hidden="true" data-pdp-reel-thumbnail-play className="pointer-events-none absolute inset-0 grid place-items-center">
                        <span className="grid size-7 place-items-center rounded-full border border-white/40 bg-black/65 text-white shadow-sm">
                          <Play className="ml-0.5 size-3.5 fill-current" />
                        </span>
                      </span>
                    </>
                  ) : (
                    <Image
                      src={preview.src}
                      alt=""
                      fill
                      sizes="(min-width: 1024px) 76px, (min-width: 640px) 64px, 72px"
                      className="object-cover"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );

  return (
    <Dialog open={fullscreenOpen} onOpenChange={setFullscreenOpen}>
      {gallery}
      {photoOpen ? (
        <MobilePhotoViewer images={images} name={name} index={currentImageIndex}
          onIndexChange={(photoIndex) => select(videos.length + photoIndex)} trigger={expandButton} />
      ) : reels.length > 0 && (
        <ReelsModalContent locale={locale} initialReel={fullscreenReel} playOnOpen={Boolean(videoThumbnails)}
          initialPoster={reels.find(({ id }) => id === fullscreenReel)?.poster} productScope={productScope}
          onReelChange={videoThumbnails ? undefined : syncReel}
          onExit={() => setFullscreenOpen(false)} finalFocus={() => reelTrigger.current ?? expandButton.current} />
      )}
    </Dialog>
  );
}
