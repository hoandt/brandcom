import { create } from "zustand";
import { persist } from "zustand/middleware";

export const desktopVideoVolume = 0.4;

type ReelPlaybackSettings = {
  autoplay: boolean;
  muted: boolean | null;
  volume: number;
  speed: number;
  setAutoplay: (autoplay: boolean) => void;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
  setSpeed: (speed: number) => void;
};

export const useReelPlaybackStore = create<ReelPlaybackSettings>()(
  persist(
    (set) => ({
      autoplay: true,
      muted: null,
      volume: 1,
      speed: 1,
      setAutoplay: (autoplay) => set({ autoplay }),
      setMuted: (muted) => set((state) => ({
        muted,
        volume: !muted && state.volume === 0 ? 1 : state.volume,
      })),
      setVolume: (volume) => set({ volume, muted: volume === 0 }),
      setSpeed: (speed) => set({ speed }),
    }),
    { name: "auria-reel-playback" },
  ),
);
