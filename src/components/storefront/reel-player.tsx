"use client";

import { ExternalLink, Play } from "lucide-react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { StorefrontReel } from "@/lib/reels";
import { desktopVideoVolume, useReelPlaybackStore } from "@/stores/reel-playback-store";
import styles from "./reels-viewer.module.css";

const mediaButton = "grid size-10 place-items-center rounded-full border border-white/25 bg-black/35 text-white backdrop-blur-sm transition-colors hover:bg-black/55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

const playbackFocus = "rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white";
export type ReelPlaybackEvent = "reel_impression" | "reel_playback_start" | "reel_watch_3_seconds";

export function ReelPlayer({ reel, children, clean, compact, desktop, autoplayDelay = 3000, onNext, onQualifiedView, onEngagement, onPlaybackChange, onDurationChange }: {
  reel: StorefrontReel;
  children: (audio: { muted: boolean; toggleMute: () => void }) => ReactNode;
  clean: boolean;
  compact: boolean;
  desktop: boolean;
  autoplayDelay?: number;
  onNext?: () => void;
  onQualifiedView: () => void;
  onEngagement: (event: ReelPlaybackEvent, reel: StorefrontReel) => void;
  onPlaybackChange?: (reelId: string, playing: boolean) => void;
  onDurationChange?: (reelId: string, duration: number) => void;
}) {
  const t = useTranslations("Homepage.media");
  const controls = useTranslations("ReelsPage");
  const player = useRef<HTMLVideoElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const playPreference = useRef<boolean | null>(null);
  const playAttempt = useRef(0);
  const counted = useRef(false);
  const watchedThreeSeconds = useRef(false);
  const { autoplay, muted, volume, speed, setMuted } = useReelPlaybackStore();
  const playbackVolume = desktop ? desktopVideoVolume : volume;
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const poster = reel.posterUrl || reel.products[0]?.image;
  const showOpeningQuestion = Boolean(reel.videoUrl && reel.openingQuestion && time < 3);

  useLayoutEffect(() => {
    playAttempt.current++;
    playPreference.current = null;
    counted.current = false;
    watchedThreeSeconds.current = false;
    setPlaying(false);
    setHasFrame(false);
    setFailed(false);
    setSoundBlocked(false);
    setTime(0);
    setDuration(0);
  }, [reel.id, reel.videoUrl]);

  useLayoutEffect(() => {
    if (player.current) {
      player.current.volume = playbackVolume;
      player.current.playbackRate = speed;
    }
  }, [playbackVolume, speed, reel.id, reel.videoUrl]);

  useEffect(() => {
    return () => onPlaybackChange?.(reel.id, false);
  }, [onPlaybackChange, reel.id]);

  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    let visible = false;
    function trackImpression() {
      if (!visible || document.hidden) return;
      onEngagement("reel_impression", reel);
      observer.disconnect();
      document.removeEventListener("visibilitychange", trackImpression);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= 0.55;
      trackImpression();
    }, { threshold: 0.55 });
    observer.observe(element);
    document.addEventListener("visibilitychange", trackImpression);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", trackImpression);
    };
  }, [onEngagement, reel]);

  const pausePlayback = useCallback((video: HTMLVideoElement) => {
    playAttempt.current++;
    video.pause();
  }, []);

  const requestPlayback = useCallback((video: HTMLVideoElement, automatic: boolean) => {
    const attempt = ++playAttempt.current;
    const { muted, volume } = useReelPlaybackStore.getState();
    video.volume = desktop ? desktopVideoVolume : volume;
    video.muted = muted ?? !desktop;
    // Assign the source during the play request so a tap can start playback immediately.
    if (!video.hasAttribute("src")) video.src = reel.videoUrl;
    setSoundBlocked(false);
    void video.play().catch((error: unknown) => {
      if (playAttempt.current !== attempt) return;
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        if (automatic && !video.muted) {
          video.muted = true;
          setSoundBlocked(true);
          void video.play().catch(() => {});
        }
        return;
      }
      if (!automatic && !(error instanceof DOMException && error.name === "AbortError")) setFailed(true);
    });
  }, [desktop, reel.videoUrl]);

  useEffect(() => {
    const video = player.current;
    if (!video || !reel.videoUrl) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let autoplayTimer: number | undefined;

    function cancelAutoplay() {
      window.clearTimeout(autoplayTimer);
      autoplayTimer = undefined;
    }

    function syncPlayback() {
      if (!video) return;
      const manual = playPreference.current === true;
      if (!visible || document.hidden || (!manual && motion.matches)) {
        cancelAutoplay();
        pausePlayback(video);
        return;
      }
      if (playPreference.current === false || video.error || !video.paused) return;
      if (manual) {
        cancelAutoplay();
        requestPlayback(video, false);
      } else {
        autoplayTimer ??= window.setTimeout(() => {
          autoplayTimer = undefined;
          if (playPreference.current === null && !document.hidden && !motion.matches && video.paused && !video.error) {
            requestPlayback(video, true);
          }
        }, autoplayDelay);
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= 0.55;
      syncPlayback();
    }, { threshold: 0.55 });
    if (surface.current) observer.observe(surface.current);
    motion.addEventListener("change", syncPlayback);
    document.addEventListener("visibilitychange", syncPlayback);
    return () => {
      cancelAutoplay();
      observer.disconnect();
      motion.removeEventListener("change", syncPlayback);
      document.removeEventListener("visibilitychange", syncPlayback);
      pausePlayback(video);
      if (!video.isConnected && video.hasAttribute("src")) {
        video.removeAttribute("src");
        video.load();
      }
    };
  }, [autoplayDelay, reel.id, reel.videoUrl, pausePlayback, requestPlayback]);

  function togglePlayback() {
    const video = player.current;
    if (!video) return;
    if (video.paused) {
      playPreference.current = true;
      if (video.error) {
        setFailed(false);
        video.load();
      }
      requestPlayback(video, false);
    } else {
      playPreference.current = false;
      pausePlayback(video);
    }
  }

  function applySound() {
    const video = player.current;
    if (!video || !reel.videoUrl) return;
    const { muted, volume } = useReelPlaybackStore.getState();
    const wasPlayingMuted = !video.paused && video.muted;
    playAttempt.current++;
    setSoundBlocked(false);
    video.volume = desktop ? desktopVideoVolume : volume;
    video.muted = muted ?? !desktop;
    if (!video.muted && wasPlayingMuted) requestPlayback(video, false);
  }

  const silent = (muted ?? !desktop) || soundBlocked;
  const elapsed = Math.min(time, duration);

  return (
    <div ref={surface} className="absolute inset-0">
      {poster && (
        <Image src={poster} alt="" fill unoptimized loading="eager" fetchPriority="high" className={styles.video} />
      )}
      <video
        key={`${reel.id}:${reel.videoUrl}`}
        ref={player}
        aria-label={reel.title}
        hidden={!reel.videoUrl}
        preload="none"
        muted={silent}
        playsInline
        loop={!autoplay || !onNext}
        className={`${styles.video} absolute inset-0 size-full ${hasFrame ? "" : "opacity-0"}`}
        onPlay={() => setPlaying(true)}
        onPlaying={() => {
          setHasFrame(true);
          onEngagement("reel_playback_start", reel);
          onPlaybackChange?.(reel.id, true);
        }}
        onPause={() => {
          setPlaying(false);
          onPlaybackChange?.(reel.id, false);
        }}
        onWaiting={() => onPlaybackChange?.(reel.id, false)}
        onEnded={() => {
          setPlaying(false);
          onPlaybackChange?.(reel.id, false);
          if (autoplay) onNext?.();
        }}
        onTimeUpdate={({ currentTarget }) => {
          setTime(currentTarget.currentTime);
          if ((counted.current && watchedThreeSeconds.current) || !Number.isFinite(currentTarget.duration)) return;
          const ranges = currentTarget.played;
          let seconds = 0;
          for (let index = 0; index < ranges.length; index++) seconds += ranges.end(index) - ranges.start(index);
          if (!counted.current && seconds >= Math.min(2, currentTarget.duration * 0.75)) {
            counted.current = true;
            onQualifiedView();
          }
          if (!watchedThreeSeconds.current && seconds >= 3) {
            watchedThreeSeconds.current = true;
            onEngagement("reel_watch_3_seconds", reel);
          }
        }}
        onDurationChange={({ currentTarget }) => {
          const seconds = Number.isFinite(currentTarget.duration) ? currentTarget.duration : 0;
          setDuration(seconds);
          if (seconds > 0) onDurationChange?.(reel.id, seconds);
        }}
        onError={() => {
          setPlaying(false);
          setHasFrame(false);
          setFailed(true);
          onPlaybackChange?.(reel.id, false);
        }}
      />
      {!compact && reel.videoUrl ? (
        <button type="button" aria-label={t(playing ? "pauseVideo" : "playVideo", { title: reel.title })}
          data-reel-swipe
          className={`${styles.swipeSurface} absolute inset-0 grid place-items-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white`}
          onClick={togglePlayback}>
          {!playing && !clean && <span className={`${mediaButton} size-14`} aria-hidden><Play size={22} /></span>}
        </button>
      ) : (
        <div data-reel-swipe aria-hidden className={`${styles.swipeSurface} absolute inset-0`} />
      )}
      {!clean && !compact && <>
        <div aria-hidden className={styles.scrim} />
        {showOpeningQuestion && (
          <p aria-hidden className={`${styles.openingQuestion} pointer-events-none absolute z-20 m-0 max-w-[65%] rounded-lg bg-black/70 px-3 py-2 font-sans text-sm font-semibold leading-snug text-white`}>
            {reel.openingQuestion}
          </p>
        )}
        {failed && <p role="status" className={`${styles.openingQuestion} absolute z-20 text-xs text-white`}>{t("videoError")}</p>}
        <div className={styles.scrubber}>
          {reel.videoUrl ? (
            <input
              className={`${styles.mediaRange} ${playbackFocus} block h-11 w-full disabled:opacity-40`}
              style={{ "--range-progress": `${duration > 0 ? elapsed / duration * 100 : 0}%` } as CSSProperties}
              type="range"
              aria-label={controls("seek")}
              min={0}
              max={duration || 1}
              step={0.1}
              value={elapsed}
              disabled={!duration}
              onChange={(event) => {
                const next = event.currentTarget.valueAsNumber;
                if (player.current) player.current.currentTime = next;
                setTime(next);
              }}
            />
          ) : (
            <a href={reel.socialUrl} target="_blank" rel="noreferrer" className={`${mediaButton} mb-1`}
              aria-label={t("openVideo", { title: reel.title })}>
              <ExternalLink size={16} aria-hidden />
            </a>
          )}
        </div>
      </>}
      {children({ muted: silent, toggleMute: () => { setMuted(!silent); applySound(); } })}
    </div>
  );
}
