"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { updateReelCounts } from "./storefront-reels-query";

const browserKey = "auria-reel-like-browser";
const browserIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function useReelLikes(locale: string) {
  const client = useQueryClient();
  const [browserId, setBrowserId] = useState<string>();
  const key = ["storefront-reel-likes", browserId];

  useEffect(() => {
    if (!globalThis.crypto?.randomUUID) return;
    const fresh = crypto.randomUUID();
    try {
      const stored = localStorage.getItem(browserKey);
      const id = stored && browserIdPattern.test(stored) ? stored : fresh;
      localStorage.setItem(browserKey, id);
      setBrowserId(id);
    } catch {
      setBrowserId(fresh);
    }
  }, []);

  const liked = useQuery<string[]>({
    queryKey: key,
    enabled: Boolean(browserId),
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/storefront/reels/likes", { signal, headers: { "x-reel-browser": browserId ?? "" } });
      if (!response.ok) throw new Error("Likes unavailable");
      return (await response.json()).reelIds;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const change = useMutation({
    mutationFn: async (reaction: { reelId: string; liked: boolean; browserId: string }) => {
      const response = await fetch("/api/storefront/reels/likes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...reaction, locale }),
      });
      if (!response.ok) throw new Error("Unable to save like");
      return await response.json() as { liked: boolean; likes: number };
    },
    onSuccess: (result, { reelId }) => {
      client.setQueryData<string[]>(key, (current = []) => result.liked
        ? [...new Set([...current, reelId])]
        : current.filter((id) => id !== reelId));
      updateReelCounts(client, locale, reelId, { likes: result.likes });
    },
  });

  function toggle(reelId: string) {
    if (!browserId || change.isPending) return;
    if (!liked.data) {
      void liked.refetch();
      return;
    }
    change.mutate({ reelId, browserId, liked: !liked.data.includes(reelId) });
  }

  return {
    likedIds: liked.data ?? [],
    pending: change.isPending ? change.variables : undefined,
    disabled: !browserId || liked.isPending || change.isPending,
    failedId: change.isError ? change.variables?.reelId : undefined,
    readFailed: liked.isError && !liked.data,
    toggle,
  };
}
