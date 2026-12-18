"use client";

import { useCallback, useEffect, useState } from "react";

const batchSize = 3;

export function reelThumbnailBatch(index: number) {
  return Math.floor(index / batchSize);
}

export function useReelThumbnailBatches(posters: readonly string[], activeIndex?: number) {
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [visibleBatches, setVisibleBatches] = useState<number[]>([]);
  const [requested, setRequested] = useState([0]);
  const [settled, setSettled] = useState(() => new Set<string>());
  const activeBatch = activeIndex === undefined ? undefined : reelThumbnailBatch(activeIndex);

  const requestBatch = useCallback((batch: number) => {
    setRequested((current) => current.includes(batch) ? current : [...current, batch]);
  }, []);

  useEffect(() => {
    if (activeBatch !== undefined) requestBatch(activeBatch);
  }, [activeBatch, requestBatch]);

  useEffect(() => {
    if (!viewport) return;
    const tiles = viewport.querySelectorAll<HTMLElement>("[data-reel-thumbnail-batch]");
    if (!("IntersectionObserver" in window)) {
      setVisibleBatches(Array.from({ length: Math.ceil(posters.length / batchSize) }, (_, index) => index));
      return;
    }

    const visible = new Set<HTMLElement>();
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        const tile = target as HTMLElement;
        if (isIntersecting) visible.add(tile);
        else visible.delete(tile);
      }
      setVisibleBatches([...new Set([...visible].map((tile) => Number(tile.dataset.reelThumbnailBatch)))].sort((a, b) => a - b));
    }, { root: viewport });
    tiles.forEach((tile) => observer.observe(tile));
    return () => observer.disconnect();
  }, [posters, viewport]);

  useEffect(() => {
    if (!viewport) return;
    const next = visibleBatches.find((batch) => batch * batchSize < posters.length && !requested.includes(batch));
    if (next === undefined) return;

    const current = requested[requested.length - 1];
    if (visibleBatches.includes(current) &&
      posters.slice(current * batchSize, (current + 1) * batchSize).some((url) => url && !settled.has(url))) return;
    requestBatch(next);
  }, [posters, requestBatch, requested, settled, viewport, visibleBatches]);

  function settlePoster(url: string) {
    setSettled((current) => current.has(url) ? current : new Set([...current, url]));
  }

  function showsPoster(index: number) {
    const batch = reelThumbnailBatch(index);
    return batch === activeBatch || requested.includes(batch);
  }

  return { setViewport, settlePoster, showsPoster };
}
