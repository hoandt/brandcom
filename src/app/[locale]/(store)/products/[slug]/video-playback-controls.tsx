import { useEffect, useState, type CSSProperties, type RefObject } from "react";
import { Maximize, Minimize, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import styles from "./product-gallery.module.css";

const mediaEvents = ["play", "pause", "ended", "volumechange", "timeupdate", "durationchange"];
const buttonClass = "grid size-10 shrink-0 place-items-center rounded-full text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white";
const reelButtonClass = "pointer-events-auto border border-white/30 bg-black/60 shadow-sm backdrop-blur-sm hover:bg-black/80";

function formatTime(seconds: number) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function VideoPlaybackControls({ player, fullscreenContainer, onPlay, onPause, onPlayOverlay, onMuteChange }: {
  player: RefObject<HTMLVideoElement | null>;
  fullscreenContainer?: RefObject<HTMLElement | null>;
  onPlay: () => void;
  onPause: () => void;
  onPlayOverlay: () => void;
  onMuteChange: (muted: boolean) => void;
}) {
  const t = useTranslations("ProductOffer");
  const [playback, setPlayback] = useState({ paused: true, muted: true, time: 0, duration: 0 });
  const [fullscreen, setFullscreen] = useState({ available: false, active: false });

  useEffect(() => {
    const video = player.current;
    const container = fullscreenContainer?.current;
    if (!video) return;

    function syncFullscreen() {
      setFullscreen({ available: document.fullscreenEnabled, active: document.fullscreenElement === container });
    }

    const syncPlayback = () => setPlayback({
      paused: video.paused || video.ended,
      muted: video.muted || video.volume === 0,
      time: video.currentTime,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
    });

    for (const event of mediaEvents) video.addEventListener(event, syncPlayback);
    if (container) {
      document.addEventListener("fullscreenchange", syncFullscreen);
      syncFullscreen();
    }
    syncPlayback();
    return () => {
      for (const event of mediaEvents) video.removeEventListener(event, syncPlayback);
      if (container) document.removeEventListener("fullscreenchange", syncFullscreen);
    };
  }, [player, fullscreenContainer]);

  function togglePlayback() {
    const video = player.current;
    if (!video) return;
    if (video.paused || video.ended) onPlay();
    else onPause();
  }

  function toggleMute() {
    const video = player.current;
    if (!video) return;
    if (video.volume === 0) video.volume = 1;
    video.muted = !playback.muted;
    onMuteChange(video.muted);
  }

  function toggleFullscreen() {
    const container = fullscreenContainer?.current;
    if (!container || !document.fullscreenEnabled) return;
    const action = document.fullscreenElement === container ? document.exitFullscreen() : container.requestFullscreen();
    void action.catch(() => undefined);
  }

  const { paused, muted, time, duration } = playback;
  const current = Math.min(time, duration);
  const progress = duration > 0 ? current / duration * 100 : 0;
  const timeLabel = `${formatTime(current)} / ${formatTime(duration)}`;
  const PlaybackIcon = paused ? Play : Pause;
  const VolumeIcon = muted ? VolumeX : Volume2;
  const FullscreenIcon = fullscreen.active ? Minimize : Maximize;
  const reel = Boolean(fullscreenContainer);
  const controlClass = cn(buttonClass, reel && reelButtonClass);

  return (
    <div className="pointer-events-none absolute inset-0" data-pdp-video-controls>
      {paused && (
        <button
          type="button"
          data-pdp-video-play-overlay
          className="pointer-events-auto absolute top-1/2 left-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/45 bg-black/60 text-white shadow-lg hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          aria-label={t("playVideo")}
          onClick={onPlayOverlay}
        >
          <Play className="ml-0.5 size-6 fill-current" aria-hidden="true" />
        </button>
      )}
      <div className={cn("absolute bottom-0 grid gap-1 text-white", reel
        ? "inset-x-2"
        : "pointer-events-auto inset-x-0 bg-linear-to-t from-foreground/90 via-foreground/65 to-transparent px-3 pb-3 pt-7 sm:px-4")}>
        <div className="flex items-center gap-1.5">
          {(!reel || !paused) && (
            <button type="button" className={controlClass} aria-label={t(paused ? "playVideo" : "pauseVideo")} onClick={togglePlayback}>
              <PlaybackIcon className="size-5" fill="currentColor" aria-hidden="true" />
            </button>
          )}
          {!reel && <span className="text-xs tabular-nums text-white/90" aria-hidden="true">{timeLabel}</span>}
          <div className="ml-auto flex items-center gap-1">
            <button type="button" className={controlClass} aria-label={t(muted ? "unmuteVideo" : "muteVideo")} onClick={toggleMute}>
              <VolumeIcon className="size-5" aria-hidden="true" />
            </button>
            {fullscreen.available && (
              <button type="button" className={controlClass} aria-label={t(fullscreen.active ? "exitVideoFullscreen" : "enterVideoFullscreen")} onClick={toggleFullscreen}>
                <FullscreenIcon className="size-4.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <input
          type="range"
          className={cn(styles.videoProgress, "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
            reel && "pointer-events-auto drop-shadow-[0_1px_2px_#000]")}
          style={{ "--video-progress": `${progress}%` } as CSSProperties}
          aria-label={t("videoProgress")}
          aria-valuetext={timeLabel}
          min={0}
          max={duration || 1}
          step={0.1}
          value={current}
          disabled={duration === 0}
          onChange={(event) => {
            if (!player.current) return;
            const time = event.currentTarget.valueAsNumber;
            player.current.currentTime = time;
            setPlayback((previous) => ({ ...previous, time }));
          }}
        />
      </div>
    </div>
  );
}
