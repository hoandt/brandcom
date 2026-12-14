"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Eye, Film, Heart, ListVideo, Settings2, Share2, Volume2, VolumeOff, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent, type Ref } from "react";
import { useCartDrawer } from "@/components/store/cart-drawer-context";
import { Switch } from "@/components/ui/switch";
import { normalizeOption } from "@/lib/reel-variants";
import type { ProductReelsScope, StorefrontReel } from "@/lib/reels";
import { updateReelCounts, useStorefrontReels } from "@/lib/storefront-reels-query";
import { useReelLikes } from "@/lib/use-reel-likes";
import { cn } from "@/lib/utils";
import { useReelPlaybackStore } from "@/stores/reel-playback-store";
import { CartIcon } from "./cart-icon";
import { ReelBuyBox } from "./reel-buy-box";
import { ReelsViewerSkeleton } from "./reels-loading";
import { ReelPlayer, type ReelPlaybackEvent } from "./reel-player";
import { ReelProductOverlay } from "./reel-product-overlay";
import { ReelSurface } from "./reel-surface";
import { useReelsDesktop } from "./use-reels-desktop";
import styles from "./reels-viewer.module.css";

const topics = ["all", "covers", "styling"] as const;
type Topic = typeof topics[number];
const sorts = ["newest", "mostViewed", "mostLiked"] as const;
const productSorts = ["galleryOrder", ...sorts] as const;
type Sort = typeof productSorts[number];
const shortSortLabels = { galleryOrder: "galleryOrder", newest: "newest", mostViewed: "mostViewedShort", mostLiked: "mostLikedShort" } as const;
type Surface = "playlist" | "settings" | "purchase";
const speeds = [0.75, 1, 1.25, 1.5];
const viewerKey = "auria-reel-viewer";
function matchesTopic(reel: StorefrontReel, topic: Topic) {
  if (topic === "all") return true;
  if (topic === "covers") return reel.products.some(({ slug }) => /mieng-dan|cover/.test(slug));
  return /\b(?:phoi|styling|outfit|style)\b/.test(normalizeOption(reel.title)) || /\/phoi-/.test(reel.videoUrl);
}

function formatDuration(duration: number) {
  const seconds = Math.floor(duration);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function productPlaylist({ product, videos }: ProductReelsScope, feed: Map<string, StorefrontReel>): StorefrontReel[] {
  const reels = new Map<string, StorefrontReel>();
  for (const video of videos) {
    const published = feed.get(video.id);
    reels.set(video.id, {
      id: video.id,
      title: video.title,
      videoUrl: video.url,
      posterUrl: video.poster || product.image || "",
      socialUrl: "",
      addedAt: null,
      views: 0,
      likes: 0,
      ...(published?.videoUrl ? published : undefined),
      feedPosition: reels.size,
      products: [product, ...(published?.products.filter(({ slug }) => slug !== product.slug) ?? [])],
    });
  }
  for (const reel of feed.values()) {
    const related = reel.products.find(({ slug }) => slug === product.slug);
    if (!reel.videoUrl || !related || reels.has(reel.id)) continue;
    reels.set(reel.id, {
      ...reel,
      feedPosition: reels.size,
      products: [related, ...reel.products.filter(({ slug }) => slug !== product.slug)],
    });
  }
  return [...reels.values()];
}

export function ReelsViewer({ locale, initialReel, initialPoster, mode = "standalone", onExit, exitRef, productScope, onReelChange }: {
  locale: string;
  initialReel?: string;
  initialPoster?: string;
  mode?: "standalone" | "embedded" | "modal";
  onExit?: () => void;
  exitRef?: Ref<HTMLButtonElement>;
  productScope?: ProductReelsScope;
  onReelChange?: (id: string) => void;
}) {
  const t = useTranslations("ReelsPage");
  const media = useTranslations("Homepage.media");
  const client = useQueryClient();
  const reactions = useReelLikes(locale);
  const { source: cartDrawer, open: openCartDrawer } = useCartDrawer();
  const playback = useReelPlaybackStore();
  const compactCount = useMemo(() => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }), [locale]);
  const titleId = useId();
  const wideViewport = useReelsDesktop();
  const desktopView = wideViewport && mode !== "modal";
  const stage = useRef<HTMLDivElement>(null);
  const desktopPlaylist = useRef<HTMLElement>(null);
  const surfaceTrigger = useRef<HTMLElement>(null);
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const cleanExit = useRef<HTMLButtonElement>(null);
  const swipeStart = useRef<{ id: number; x: number; y: number; playlistHandle: HTMLElement | null } | null>(null);
  const suppressSwipeClick = useRef(false);
  const wheelAt = useRef(0);
  const sessionViewer = useRef<string | undefined>(undefined);
  const watched = useRef(new Set<string>());
  const trackedEvents = useRef(new Set<string>());
  const [topic, setTopic] = useState<Topic>("all");
  const [playbackTopic, setPlaybackTopic] = useState<Topic>("all");
  const [sort, setSort] = useState<Sort>(productScope ? "galleryOrder" : "newest");
  const [selectedReelId, setSelectedReelId] = useState(initialReel);
  const [playingReelId, setPlayingReelId] = useState<string>();
  const [playerDurations, setPlayerDurations] = useState<Record<string, number>>({});
  const [surface, setSurface] = useState<Surface>();
  const [purchaseProduct, setPurchaseProduct] = useState<string>();
  const [desktopProduct, setDesktopProduct] = useState<{ reelId: string; slug: string }>();
  const [clean, setClean] = useState(false);
  const [notice, setNotice] = useState<"copied" | "failed" | "addedToCart">();
  const { data, isPending, isError, isFetching, refetch } = useStorefrontReels(locale);

  const recordView = useMutation({
    mutationFn: async ({ reelId, viewerId }: { reelId: string; viewerId: string }) => {
      const response = await fetch("/api/storefront/reels/views", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ reelId, viewerId, locale }),
        keepalive: true,
      });
      if (response.status >= 500) throw new Error("Reel view unavailable");
      if (response.status === 200) return (await response.json()) as { views: number };
    },
    onSuccess: (result, { reelId }) => {
      if (result) updateReelCounts(client, locale, reelId, { views: result.views });
    },
    retry: 1,
  });

  const feed = useMemo(() => new Map(data?.map((reel) => [reel.id, reel])), [data]);
  const sorted = useMemo(() => (productScope ? productPlaylist(productScope, feed) : [...feed.values()]).sort((a, b) => {
    const difference = sort === "newest" ? (b.addedAt ?? "").localeCompare(a.addedAt ?? "")
      : sort === "mostLiked" ? b.likes - a.likes
      : sort === "mostViewed" ? b.views - a.views : 0;
    return difference || a.feedPosition - b.feedPosition;
  }), [feed, productScope, sort]);
  const availableSorts = productScope ? productSorts : sorts;
  const playlist = sorted.filter((reel) => matchesTopic(reel, topic));
  const queue = useMemo(() => sorted.filter((reel) => matchesTopic(reel, playbackTopic)), [sorted, playbackTopic]);
  const currentQueue = queue.length ? queue : sorted;
  const activeIndex = Math.max(0, currentQueue.findIndex(({ id }) => id === selectedReelId));
  const active = currentQueue[activeIndex];
  const activeId = active?.id;
  const activeIsPublished = activeId !== undefined && feed.has(activeId);
  const savedLike = activeId !== undefined && reactions.likedIds.includes(activeId);
  const liked = reactions.pending && reactions.pending.reelId === activeId ? reactions.pending.liked : savedLike;
  const likeCount = Math.max(0, (active?.likes ?? 0) + Number(liked) - Number(savedLike));
  const buying = !desktopView && surface === "purchase";
  const playlistOpen = !desktopView && surface === "playlist";
  const blocked = Boolean(playlistOpen || buying || surface === "settings" || cartDrawer);
  const purchase = active?.products.find(({ slug }) => slug === purchaseProduct);
  const selectedSlug = desktopProduct?.reelId === activeId ? desktopProduct?.slug : undefined;
  const featured = active?.products.find(({ slug }) => slug === selectedSlug) ?? active?.products[0];
  const networkStatus = isError && !data ? media("videoLoadError") : t("empty");

  const select = useCallback((reelId: string) => {
    setSelectedReelId(reelId);
    setNotice(undefined);
  }, []);

  const step = useCallback((direction: number) => {
    const next = currentQueue[activeIndex + direction];
    if (next) select(next.id);
  }, [activeIndex, currentQueue, select]);

  useEffect(() => {
    if (activeId) onReelChange?.(activeId);
  }, [activeId, onReelChange]);

  function pickSort(value: Sort) {
    if (activeId) setSelectedReelId(activeId);
    setSort(value);
  }

  function showSurface(next: Surface, trigger: HTMLElement) {
    surfaceTrigger.current = trigger;
    setSurface(next);
  }

  function startSwipe(event: PointerEvent<HTMLDivElement>) {
    swipeStart.current = null;
    suppressSwipeClick.current = false;
    if (!event.isPrimary || event.button !== 0 || blocked || !(event.target instanceof Element)) return;
    const target = event.target.closest<HTMLElement>("[data-reel-swipe], [data-reel-playlist-handle]");
    if (!target) return;
    swipeStart.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      playlistHandle: target.hasAttribute("data-reel-playlist-handle") ? target : null,
    };
    target.setPointerCapture(event.pointerId);
  }

  function finishSwipe(event: PointerEvent<HTMLDivElement>) {
    const start = swipeStart.current;
    if (!start || start.id !== event.pointerId) return;
    swipeStart.current = null;
    const vertical = event.clientY - start.y;
    const horizontal = event.clientX - start.x;
    suppressSwipeClick.current = Math.max(Math.abs(vertical), Math.abs(horizontal)) >= 44;
    if (Math.abs(vertical) < 44 || Math.abs(vertical) <= Math.abs(horizontal) * 1.25) return;
    if (start.playlistHandle) {
      if (vertical < 0) showSurface("playlist", start.playlistHandle);
    } else {
      step(vertical < 0 ? 1 : -1);
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (blocked || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) return;
      if (mode !== "standalone" && (!(event.target instanceof Node) || !stage.current?.contains(event.target))) return;
      if (currentQueue.length < 2) return;
      event.preventDefault();
      step(event.key === "ArrowDown" ? 1 : -1);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [blocked, currentQueue.length, mode, step]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (desktopView) setSurface((current) => current === "settings" ? current : undefined);
  }, [desktopView]);

  useEffect(() => {
    const list = desktopPlaylist.current;
    const scroller = list?.querySelector<HTMLElement>("[data-playlist-scroll]");
    const selected = scroller?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!scroller || !selected) return;
    const bounds = scroller.getBoundingClientRect();
    const item = selected.getBoundingClientRect();
    if (item.top < bounds.top) scroller.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) scroller.scrollTop += item.bottom - bounds.bottom;
  }, [activeId, desktopView, sort, topic]);

  const updatePlayback = useCallback((reelId: string, playing: boolean) => {
    setPlayingReelId((current) => playing ? reelId : current === reelId ? undefined : current);
  }, []);

  const updateDuration = useCallback((reelId: string, duration: number) => {
    setPlayerDurations((current) => current[reelId] === duration ? current : { ...current, [reelId]: duration });
  }, []);

  async function shareReel(reel: StorefrontReel) {
    const url = new URL(productScope && !feed.has(reel.id) ? productScope.product.href : `/${locale}/reels`, location.origin);
    if (feed.has(reel.id)) url.searchParams.set("reel", reel.id);
    try {
      if (navigator.share) await navigator.share({ title: reel.title, url: url.href });
      else {
        await navigator.clipboard.writeText(url.href);
        setNotice("copied");
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setNotice("failed");
    }
  }

  const trackReel = useCallback((event: ReelPlaybackEvent | "reel_featured_add_to_bag", reel: StorefrontReel) => {
    const key = `${event}:${reel.id}`;
    if (trackedEvents.current.has(key)) return;
    trackedEvents.current.add(key);
    const details = {
      reel_id: reel.id,
      product_slug: reel.products[0]?.slug,
      reel_hook: reel.openingQuestion ? "question" : "standard",
    };
    if (window.gtag) window.gtag("event", event, details);
    else (window.dataLayer ??= []).push({ event, ...details });
  }, []);

  function countView(reelId: string) {
    if (!feed.has(reelId) || watched.current.has(reelId) || !globalThis.crypto?.randomUUID) return;
    watched.current.add(reelId);
    if (!sessionViewer.current) {
      const fresh = crypto.randomUUID();
      try {
        sessionViewer.current = sessionStorage.getItem(viewerKey) ?? fresh;
        sessionStorage.setItem(viewerKey, sessionViewer.current);
      } catch {
        sessionViewer.current = fresh;
      }
    }
    recordView.mutate({ reelId, viewerId: sessionViewer.current });
  }

  function added(productSlug: string) {
    if (active && productSlug === active.products[0]?.slug) trackReel("reel_featured_add_to_bag", active);
    setSurface(undefined);
    setNotice("addedToCart");
    openCartDrawer(mode === "standalone" && desktopView ? "header" : "reels");
  }

  const exit = onExit ? (
    <button ref={exitRef} type="button" className={styles.hudButton} aria-label={t(productScope ? "exitProductReels" : "exitHomepageReels")} onClick={onExit}>
      <X size={19} aria-hidden />
    </button>
  ) : (
    <Link href={mode === "embedded" ? "#home-hero" : `/${locale}#home-shopping`} className={styles.hudButton} aria-label={t("backHome")}>
      <X size={19} aria-hidden />
    </Link>
  );

  if (isPending && !productScope) {
    return <ReelsViewerSkeleton mode={mode} exit={exit} posterUrl={initialPoster} />;
  }

  const playlistCategories = productScope ? undefined : (
    <div role="group" aria-label={t("topics")} className={styles.playlistTabs}>
      {topics.map((value) => (
        <button type="button" className={styles.playlistTab} key={value} aria-pressed={topic === value} onClick={() => setTopic(value)}>
          {t(value)}
        </button>
      ))}
    </div>
  );

  const playlistSort = (
    <div className={styles.playlistSortBar} data-product-scope={Boolean(productScope) || undefined}>
      <span className={styles.playlistCount} aria-live="polite">{t("playlistCount", { count: playlist.length })}</span>
      <div role="group" aria-label={t("sort")} className={styles.playlistSortChips}>
        {availableSorts.map((value) => (
          <button type="button" className={styles.playlistSortChip} key={value} aria-pressed={sort === value} onClick={() => pickSort(value)}>
            <span>
              {sort === value && <ArrowUpDown size={12} aria-hidden />}
              {t(shortSortLabels[value])}
            </span>
          </button>
        ))}
      </div>
      <div className={styles.playlistSortMenu}>
        <ArrowUpDown size={12} aria-hidden className={styles.sortMenuIcon} />
        <select aria-label={t("sort")} value={sort} onChange={(event) => pickSort(event.target.value as Sort)}>
          {availableSorts.map((value) => <option key={value} value={value}>{t(shortSortLabels[value])}</option>)}
        </select>
        <ChevronDown size={12} aria-hidden className={styles.sortMenuChevron} />
      </div>
    </div>
  );

  const playlistContent = (
    <div className={`min-h-0 flex-1 overflow-y-auto p-3 ${mode === "embedded" ? "" : "overscroll-contain"}`} data-playlist-scroll>
      {playlist.length === 0 && <p role="status" className="text-sm text-muted-foreground">{t("noTopicReels")}</p>}
      {productScope && isError && !data && (
        <p role="status" className="mb-2 text-sm text-muted-foreground">
          {media("videoLoadError")} <button type="button" className="min-h-11 underline" onClick={() => void refetch()}>{media("retryVideos")}</button>
        </p>
      )}
      <ul className={styles.playlistGrid}>
        {playlist.map((reel) => {
          const current = reel.id === activeId;
          const duration = playerDurations[reel.id] ?? reel.durationSeconds;
          return (
            <li key={reel.id} className="min-w-0">
              <button type="button" aria-current={current ? "true" : undefined}
                className="block w-full overflow-hidden rounded-lg border border-border text-left focus-visible:outline-2 aria-current:border-primary"
                onClick={() => {
                  select(reel.id);
                  setPlaybackTopic(topic);
                  setSurface(undefined);
                }}>
                <span className="relative grid aspect-[9/14] w-full place-items-center overflow-hidden bg-muted">
                  {reel.posterUrl ? <Image src={reel.posterUrl} alt="" fill unoptimized fetchPriority="low" className="object-cover" /> : <Film size={20} aria-hidden />}
                  {duration !== undefined && <span className={styles.duration}>{formatDuration(duration)}</span>}
                  <span className="absolute inset-x-0 bottom-0 grid gap-1 bg-linear-to-t from-black via-black/70 to-transparent px-2 pt-6 pb-2 text-white">
                    {current && <span className="w-fit rounded bg-primary px-1 text-[10px] font-semibold text-primary-foreground">{t(playingReelId === reel.id ? "nowPlaying" : "selectedVideo")}</span>}
                    <span className="line-clamp-2 text-xs leading-tight font-semibold">{reel.shortTitle || reel.title}</span>
                  </span>
                </span>
                {feed.has(reel.id) && <span className="flex min-h-7 items-center justify-between gap-1 px-2 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1" aria-label={t("views", { count: reel.views })}><Eye size={12} aria-hidden /> {compactCount.format(reel.views)}</span>
                  <span className="inline-flex items-center gap-1" aria-label={t("likes", { count: reel.likes })}><Heart size={12} aria-hidden /> {compactCount.format(reel.likes)}</span>
                </span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );

  return (
    <section className={cn(styles.viewer, mode === "standalone" && styles.standalone, mode === "modal" && styles.modalViewer)} aria-labelledby={titleId}>
      {mode === "standalone" ? <h1 id={titleId} className="sr-only">{t("title")}</h1>
        : <h2 id={titleId} className="sr-only">{t("title")}</h2>}
      {data && (isFetching || isError) && <p role="status" className="sr-only">{t(isError && !isFetching ? "staleFeed" : "refreshingFeed")}</p>}
      <div className={styles.columns}>
        <aside ref={desktopPlaylist} data-reels-playlist className={styles.desktopPlaylist} aria-label={t("playlist")}>
          {desktopView && data && (
            <>
              <div className={styles.playlistHeader}>
                <div className={styles.playlistTabRow}>{playlistCategories}</div>
                {playlistSort}
              </div>
              {playlistContent}
            </>
          )}
        </aside>
        <div className={styles.stageColumn}>
          <div ref={stage} className={styles.stage} data-reels-stage data-buying={buying || undefined}
            onPointerDown={startSwipe} onPointerUp={finishSwipe} onPointerCancel={() => { swipeStart.current = null; }}
            onWheel={(event) => {
              if (mode === "embedded" || blocked || Math.abs(event.deltaY) < 12 || performance.now() - wheelAt.current < 450) return;
              wheelAt.current = performance.now();
              step(event.deltaY > 0 ? 1 : -1);
            }}
            onClickCapture={(event) => {
              if (!suppressSwipeClick.current || event.detail === 0) return;
              suppressSwipeClick.current = false;
              event.stopPropagation();
              event.preventDefault();
            }}>
            {active ? (
              <ReelPlayer reel={active} clean={clean} compact={buying} desktop={desktopView}
                autoplayDelay={mode === "modal" && !productScope && active.id === initialReel ? 0 : undefined}
                onNext={blocked || activeIndex + 1 >= currentQueue.length ? undefined : () => step(1)}
                onQualifiedView={() => countView(active.id)} onEngagement={trackReel}
                onPlaybackChange={updatePlayback} onDurationChange={updateDuration}>
                {({ muted, toggleMute }) => <>
                  {clean ? (
                    <button ref={cleanExit} type="button" className={`${styles.hud} ${styles.hudPill}`} onClick={() => {
                      setClean(false);
                      requestAnimationFrame(() => settingsTrigger.current?.focus({ preventScroll: true }));
                    }}>{t("exitCleanMode")}</button>
                  ) : (
                    <div className={styles.hudGroup} inert={buying || undefined}>
                      <div className={styles.hud}>
                        {exit}
                        <button type="button" className={`${styles.hudPill} ${styles.mobileControl}`} aria-haspopup="dialog" aria-expanded={playlistOpen}
                          onClick={(event) => showSurface("playlist", event.currentTarget)}>
                          <span className="truncate">{topic === "all" ? t(productScope ? "relatedCount" : "allCount", { count: sorted.length }) : `${t(topic)} (${playlist.length})`}</span>
                          <ChevronDown size={14} className="shrink-0" aria-hidden />
                        </button>
                        <div className="ml-auto flex shrink-0 gap-1">
                          <button type="button" className={styles.hudButton} aria-label={t("muteReels")} aria-pressed={muted} onClick={toggleMute}>
                            {muted ? <VolumeOff size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
                          </button>
                          <button ref={settingsTrigger} type="button" className={styles.hudButton} aria-label={t("playbackSettings")}
                            aria-haspopup="dialog" aria-expanded={surface === "settings"} onClick={(event) => showSurface("settings", event.currentTarget)}>
                            <Settings2 size={18} aria-hidden />
                          </button>
                          <div className={mode === "standalone" ? styles.mobileControl : undefined}><CartIcon placement="reels" /></div>
                        </div>
                      </div>
                      <div className={styles.bottomHud}>
                        <div className="min-w-0">
                          {!desktopView && active.products.length > 0 && (
                            <ReelProductOverlay key={active.id} products={active.products} buying={buying} onBuy={(slug, trigger) => {
                              setPurchaseProduct(slug);
                              showSurface("purchase", trigger);
                            }} />
                          )}
                          <p className="m-0 mt-2 line-clamp-2 text-sm font-semibold leading-snug">{active.title}</p>
                        </div>
                        <div className="pointer-events-auto flex flex-col gap-1">
                          {activeIsPublished && <button type="button" className={styles.hudButton} aria-label={t(liked ? "unlike" : "like") + ". " + t("likes", { count: likeCount })}
                            aria-pressed={liked} disabled={reactions.disabled} onClick={() => reactions.toggle(active.id)} data-reel-likes>
                            <Heart size={17} className={liked ? "fill-current" : ""} aria-hidden />
                            <span className="text-[10px] leading-none" aria-hidden>{compactCount.format(likeCount)}</span>
                          </button>}
                          <button type="button" className={styles.hudButton} aria-label={t("share")} onClick={() => void shareReel(active)}>
                            <Share2 size={18} aria-hidden />
                          </button>
                          <button type="button" className={`${styles.hudButton} ${styles.mobileControl}`} data-reel-playlist-handle aria-label={t("playlist")} aria-haspopup="dialog"
                            aria-expanded={playlistOpen} onClick={(event) => showSurface("playlist", event.currentTarget)}>
                            <ListVideo size={19} aria-hidden />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                  <ReelSurface kind="settings" stage={stage} title={t("playbackSettings")} open={surface === "settings"}
                    onClose={() => setSurface(undefined)} finalFocus={() => cleanExit.current ?? surfaceTrigger.current}>
                    <div className="grid gap-1 px-3 pb-3">
                      <label className={styles.setting}>
                        {t("cleanMode")}
                        <Switch aria-label={t("cleanMode")} checked={clean} className={styles.switchTarget} onCheckedChange={(checked) => {
                          setClean(checked);
                          setSurface(undefined);
                          if (checked) requestAnimationFrame(() => cleanExit.current?.focus({ preventScroll: true }));
                        }} />
                      </label>
                      <label className={styles.setting}>{t("autoplayNext")} <Switch aria-label={t("autoplayNext")} className={styles.switchTarget} checked={playback.autoplay} onCheckedChange={playback.setAutoplay} /></label>
                      <label className={styles.setting}>{t("audio")} <Switch aria-label={t("audio")} className={styles.switchTarget} checked={!muted} onCheckedChange={toggleMute} /></label>
                      <div role="group" aria-label={t("playbackSpeed")}>
                        <p className="mb-1 text-xs font-semibold text-muted-foreground">{t("playbackSpeed")}</p>
                        <div className="grid grid-cols-4 gap-1">
                          {speeds.map((speed) => (
                            <button className={styles.filterButton} type="button" key={speed} aria-pressed={playback.speed === speed} onClick={() => playback.setSpeed(speed)}>{speed}×</button>
                          ))}
                        </div>
                      </div>
                      <label className={`grid gap-1 pt-2 text-xs font-semibold text-muted-foreground ${styles.mobileControl}`}>
                        {t("sort")}
                        <select value={sort} onChange={(event) => pickSort(event.target.value as Sort)} className="min-h-11 rounded-lg border border-border bg-background px-2 text-sm text-foreground">
                          {availableSorts.map((value) => <option key={value} value={value}>{t(value)}</option>)}
                        </select>
                      </label>
                    </div>
                  </ReelSurface>
                </>}
              </ReelPlayer>
            ) : (
              <>
                <div className={styles.hud}>{exit}</div>
                <div role="status" className="absolute inset-x-5 top-1/2 text-center text-sm text-white">
                  {networkStatus} {isError && <button type="button" className="min-h-11 underline" onClick={() => void refetch()}>{media("retryVideos")}</button>}
                </div>
              </>
            )}
            {!clean && !blocked && (notice || (activeIsPublished && (reactions.readFailed || reactions.failedId === activeId))) && (
              <p role="status" className={styles.toast}>{t(notice ?? "likeFailed")}</p>
            )}

            <ReelSurface kind="playlist" stage={stage} title={t(productScope ? "productReelsTitle" : "playlist")} open={playlistOpen}
              onClose={() => setSurface(undefined)} finalFocus={() => surfaceTrigger.current}
              playlistHeader={{ categories: playlistCategories, sort: playlistSort }}>
              {playlistContent}
            </ReelSurface>

            <ReelSurface kind="purchase" stage={stage} title={t("taggedProducts")} open={buying}
              onClose={() => setSurface(undefined)} finalFocus={() => surfaceTrigger.current}>
              {purchase && <ReelBuyBox key={purchase.slug} product={purchase} locale={locale} onAdded={added} />}
            </ReelSurface>
          </div>
          {active && !clean && !blocked && (
            <div className={styles.desktopNavigation}>
              <button type="button" aria-label={media("previousVideos")} disabled={activeIndex === 0} onClick={() => step(-1)} className={styles.hudButton}><ArrowUp size={18} aria-hidden /></button>
              <button type="button" aria-label={media("nextVideos")} disabled={activeIndex + 1 >= currentQueue.length} onClick={() => step(1)} className={styles.hudButton}><ArrowDown size={18} aria-hidden /></button>
            </div>
          )}
        </div>
        <aside data-reels-buy-box className={styles.desktopBuyBox} aria-label={t("taggedProducts")}>
          <h2 className="m-0 px-3 pt-3 pb-2 font-sans text-sm font-semibold">{t("taggedProducts")}</h2>
          {desktopView && active && (
            <>
              {active.products.length > 1 && (
                <div className="flex min-h-11 shrink-0 items-center gap-1.5 overflow-x-auto px-3 pb-1" role="group" aria-label={t("taggedProducts")}>
                  {active.products.map((product) => (
                    <button type="button" className={styles.filterButton} key={product.slug} aria-pressed={featured?.slug === product.slug}
                      onClick={() => setDesktopProduct({ reelId: active.id, slug: product.slug })}>
                      {product.title}
                    </button>
                  ))}
                </div>
              )}
              {featured ? <ReelBuyBox key={`${active.id}:${featured.slug}`} product={featured} locale={locale} onAdded={added} />
                : <p className="mx-3 mb-3 text-sm text-muted-foreground">{t("noProducts")}</p>}
            </>
          )}
          {desktopView && !active && <p className="mx-3 mb-3 text-sm text-muted-foreground">{networkStatus}</p>}
        </aside>
      </div>
    </section>
  );
}
