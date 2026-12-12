"use client";

import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { z } from "zod";
import type { StorefrontReel } from "./reels";

const cacheLifetime = 30 * 60_000;
const snapshotSchema = z.object({
  updatedAt: z.number().int().positive(),
  reels: z.array(z.object({
    id: z.string(),
    title: z.string(),
    shortTitle: z.string().optional(),
    shortDescription: z.string().optional(),
    openingQuestion: z.string().optional(),
    durationSeconds: z.number().positive().optional(),
    videoUrl: z.string(),
    posterUrl: z.string(),
    socialUrl: z.string(),
    addedAt: z.string().nullable(),
    feedPosition: z.number().int().nonnegative(),
    views: z.number().int().nonnegative(),
    likes: z.number().int().nonnegative().default(0),
    products: z.array(z.object({
      slug: z.string(),
      href: z.string(),
      title: z.string(),
      price: z.string(),
      image: z.string().optional(),
    })),
  })),
});

function saveSnapshot(locale: string, reels: StorefrontReel[], updatedAt: number) {
  try {
    sessionStorage.setItem(`auria-storefront-reels-v1:${locale}`, JSON.stringify({ reels, updatedAt }));
  } catch {
    // The in-memory query cache remains available.
  }
}

export function updateReelCounts(client: QueryClient, locale: string, reelId: string, counts: Partial<Pick<StorefrontReel, "views" | "likes">>) {
  const key = ["storefront-reels", locale];
  const updatedAt = client.getQueryState(key)?.dataUpdatedAt;
  const reels = client.setQueryData<StorefrontReel[]>(key, (current) =>
    current?.map((reel) => reel.id !== reelId ? reel : {
      ...reel,
      likes: counts.likes ?? reel.likes,
      views: Math.max(reel.views, counts.views ?? 0),
    }),
  { updatedAt });
  if (reels && updatedAt) saveSnapshot(locale, reels, updatedAt);
}

export function useStorefrontReels(locale: string, enabled = true) {
  const client = useQueryClient();
  const [loadedLocale, setLoadedLocale] = useState<string>();
  const storageKey = `auria-storefront-reels-v1:${locale}`;

  useEffect(() => {
    if (!enabled) return;
    const queryKey = ["storefront-reels", locale];
    if (client.getQueryData(queryKey) === undefined) {
      try {
        const snapshot = snapshotSchema.safeParse(JSON.parse(sessionStorage.getItem(storageKey) ?? "null"));
        const now = Date.now();
        if (snapshot.success && snapshot.data.updatedAt <= now && now - snapshot.data.updatedAt < cacheLifetime) {
          client.setQueryData(queryKey, snapshot.data.reels, { updatedAt: snapshot.data.updatedAt });
        }
      } catch {
        // Storage may be disabled or contain an invalid snapshot.
      }
    }
    setLoadedLocale(locale);
  }, [client, enabled, locale, storageKey]);

  return useQuery<StorefrontReel[]>({
    queryKey: ["storefront-reels", locale],
    enabled: enabled && loadedLocale === locale,
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/storefront/reels?locale=${encodeURIComponent(locale)}`, { signal });
      if (!response.ok) throw new Error("Reel feed unavailable");
      const reels = await response.json() as StorefrontReel[];
      if (!signal.aborted) saveSnapshot(locale, reels, Date.now());
      return reels;
    },
    staleTime: 30_000,
    gcTime: cacheLifetime,
    refetchOnWindowFocus: false,
  });
}
