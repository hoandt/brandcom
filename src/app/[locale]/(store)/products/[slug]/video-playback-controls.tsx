import { useEffect, useState, type CSSProperties, type RefObject } from "react";
import { Maximize, Minimize, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useTranslations } from "next-intl";
import styles from "./product-gallery.module.css";

const mediaEvents = ["play", "pause", "ended", "volumechange", "timeupdate", "durationchange"];
const buttonClass = "grid size-10 shrink-0 place-items-center rounded-full text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white";

function formatTime(seconds: number) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function VideoPlaybackControls({ player, frame, onPlay, onMuteChange, nativeFullscreen }: {
  player: RefObject<HTMLVideoElement | null>;
  frame: RefObject<HTMLDivElement | null>;
  onPlay: () => void;
  onMuteChange: (muted: boolean) => void;
  nativeFullscreen: boolean;
}) {
  const t = useTranslations("ProductOffer");
  const [playback, setPlayback] = useState({ paused: true, muted: true, time: 0, duration: 0 });
  const [fullscreen, setFullscreen] = useState({ available: false, active: false });

  useEffect(() => {
    const video = player.current;
    const container = frame.current;
    if (!video || !container) return;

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
    if (nativeFullscreen) {
      document.addEventListener("fullscreenchange", syncFullscreen);
      syncFullscreen();
    }
    syncPlayback();
    return () => {
      for (const event of mediaEvents) video.removeEventListener(event, syncPlayback);
      if (nativeFullscreen) document.removeEventListener("fullscreenchange", syncFullscreen);
    };
  }, [player, frame, nativeFullscreen]);

  function togglePlayback() {
    const video = player.current;
    if (!video) return;
    if (video.paused || video.ended) onPlay();
    else video.pause();
  }

  function toggleMute() {
    const video = player.current;
    if (!video) return;
    if (video.volume === 0) video.volume = 1;
    video.muted = !playback.muted;
    onMuteChange(video.muted);
  }

  function toggleFullscreen() {
    const container = frame.current;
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

  return (
    <div className="absolute inset-x-0 bottom-0 grid gap-1 bg-linear-to-t from-foreground/90 via-foreground/65 to-transparent px-3 pb-3 pt-7 text-white sm:px-4" data-pdp-video-controls>
      <div className="flex items-center gap-1.5">
        <button type="button" className={buttonClass} aria-label={t(paused ? "playVideo" : "pauseVideo")} onClick={togglePlayback}>
          <PlaybackIcon className="size-5" fill="currentColor" aria-hidden="true" />
        </button>
        <span className="text-xs tabular-nums text-white/90" aria-hidden="true">{timeLabel}</span>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" className={buttonClass} aria-label={t(muted ? "unmuteVideo" : "muteVideo")} onClick={toggleMute}>
            <VolumeIcon className="size-5" aria-hidden="true" />
          </button>
          {nativeFullscreen && fullscreen.available && (
            <button type="button" className={buttonClass} aria-label={t(fullscreen.active ? "exitVideoFullscreen" : "enterVideoFullscreen")} onClick={toggleFullscreen}>
              <FullscreenIcon className="size-4.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <input
        type="range"
        className={`${styles.videoProgress} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`}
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
  );
}
