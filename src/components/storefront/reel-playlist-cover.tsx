"use client";

import { Film } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import type { ReelThumbnail } from "@/lib/reels";
import styles from "./reels-viewer.module.css";
import { useReelsDesktop } from "./use-reels-desktop";
import { reelThumbnailBatch, useReelThumbnailBatches } from "./use-reel-thumbnail-batches";

export function ReelPlaylistCover({ posterUrl, title, duration, status, eager = false, onSettled }: {
  posterUrl: string;
  title: string;
  duration?: number;
  status?: string;
  eager?: boolean;
  onSettled?: () => void;
}) {
  const seconds = duration === undefined ? undefined : Math.floor(duration);

  return (
    <span className={`${styles.playlistCover} relative grid w-full place-items-center overflow-hidden bg-muted`}>
      {posterUrl ? <Image src={posterUrl} alt="" fill unoptimized loading={eager ? "eager" : "lazy"}
        onLoad={onSettled} onError={onSettled} className="object-cover" />
        : <Film size={20} aria-hidden />}
      {seconds !== undefined && (
        <span className={styles.duration}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
      )}
      <span className="absolute inset-x-0 bottom-0 grid gap-1 bg-linear-to-t from-black via-black/70 to-transparent px-2 pt-6 pb-2 text-white">
        {status && <span className="w-fit rounded bg-primary px-1 text-[10px] font-semibold text-primary-foreground">{status}</span>}
        <span className="line-clamp-2 text-xs leading-tight font-semibold">{title}</span>
      </span>
    </span>
  );
}

export function ReelPlaylistPreview({ items, locale }: { items: ReelThumbnail[]; locale: string }) {
  const t = useTranslations("ReelsPage");
  const desktop = useReelsDesktop();
  const posters = useMemo(() => items.map(({ posterUrl }) => posterUrl), [items]);
  const { setViewport, settlePoster, showsPoster } = useReelThumbnailBatches(posters);

  return (
    <div ref={setViewport} className={`${styles.playlistViewport} min-h-0 flex-1 overflow-y-auto`} data-reel-preview-list>
      <ul className={styles.playlistGrid} aria-label={t("playlist")}>
        {items.map((reel, index) => (
          <li key={reel.id} className="min-w-0" data-reel-thumbnail-batch={reelThumbnailBatch(index)}>
            <Link href={`/${locale}/reels?reel=${reel.id}`} prefetch={false}
              className="block overflow-hidden rounded-lg border border-border focus-visible:outline-2">
              <ReelPlaylistCover posterUrl={showsPoster(index) ? reel.posterUrl : ""} title={reel.shortTitle || reel.title}
                duration={reel.durationSeconds} eager={desktop} onSettled={() => settlePoster(reel.posterUrl)} />
              <span aria-hidden className={`${styles.playlistMetrics} flex items-center justify-between px-2`}>
                <span className="h-2 w-5 rounded-full bg-white/[.13]" />
                <span className="h-2 w-4 rounded-full bg-white/[.13]" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
