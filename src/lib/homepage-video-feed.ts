import { getTranslations } from "next-intl/server";
import { cache } from "react";
import { auriaEditVideoDirectory, auriaEditVideos, type AuriaEditVideo } from "@/lib/auria-edit-videos";
import { getDynamicComponent } from "@/lib/dynamic-components";
import { socialVideoSchema, type HomepageVideoFeed, type SocialVideoClip, type SocialVideoFeedItem } from "@/lib/homepage-media";
import { prisma } from "@/lib/prisma";
import { reelDurations } from "@/lib/reel-duration-metadata";
import type { ProductReelVideo, ReelProduct, ReelThumbnail, StorefrontReel } from "@/lib/reels";
import { getPublishedProductReels, getPublishedReels, normalizeReelUrl, reelId } from "@/lib/reels.server";
import { storefrontProductCache } from "@/lib/storefront-product-cache";
import { storefrontSiteUrl } from "@/lib/storefront-seo";
import { getStoreSettings } from "@/lib/store-settings";
import { formatPrice, formatStorefrontProductName } from "@/lib/utils";

const storefrontOrigin = new URL(storefrontSiteUrl).origin;
const productVideoPosters = new Map([
  [
    "https://mms.vod.susercontent.com/file/api/v4/11110105/mms/vn-11110105-6vas7-msnp7d1vk4qva6.16000081788411715.mp4",
    `${auriaEditVideoDirectory}/mieng-dan-keo-giot-nuoc-thong-hoi-reel.webp`,
  ],
]);

function curatedReelMedia(clip: SocialVideoClip) {
  const videoUrl = normalizeReelUrl(clip.videoUrl);
  const socialUrl = normalizeReelUrl(clip.socialUrl);
  if (!videoUrl && !socialUrl) return;
  return { videoUrl, socialUrl, id: reelId({ videoUrl, socialUrl }) };
}

function bundledVideoClip(clip: AuriaEditVideo, title: string): SocialVideoClip {
  const base = `${auriaEditVideoDirectory}/${clip.slug}`;
  return {
    title,
    posterUrl: `${base}.webp`,
    videoUrl: `${base}.mp4`,
    socialUrl: "",
    productUrl: `/products/${clip.productSlug}`,
    relatedProduct: clip.relatedProduct,
    openingQuestion: clip.openingQuestion ? title : undefined,
  };
}

export const getHomepageVideoContent = cache(async (locale: string): Promise<{ heading: string; items: SocialVideoClip[] } | null> => {
  const config = socialVideoSchema.safeParse(await getDynamicComponent<unknown>("video-social-preview"));
  if (!config.success) return null;

  const t = await getTranslations({ locale, namespace: "Homepage.media" });
  const savedVideoUrls = new Set(config.data.items.map(({ videoUrl }) => videoUrl));
  const bundledClips = config.data.includeBundledVideos === false ? [] : auriaEditVideos
    .map((clip) => bundledVideoClip(clip, t(`clips.${clip.slug}`)))
    .filter((clip) => !savedVideoUrls.has(clip.videoUrl));

  return { heading: config.data.heading || t("socialVideos"), items: [...bundledClips, ...config.data.items] };
});

function getProductSlug(href: string) {
  if (!href) return;
  try {
    const url = new URL(href, storefrontOrigin);
    if (url.origin !== storefrontOrigin) return;
    const slug = /^\/(?:(?:vi|en|th)\/)?products\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    if (slug) return decodeURIComponent(slug);
  } catch {
    return undefined;
  }
}

function directProductVideoUrl(value: string | null | undefined) {
  const src = value?.trim();
  if (!src) return;

  try {
    const url = new URL(src, storefrontOrigin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return;
    // Some products still have Shopee Seller Centre listings in the video field.
    if (url.hostname === "banhang.shopee.vn" && url.pathname.startsWith("/portal/")) return;
    return url.href;
  } catch {
    return undefined;
  }
}

export async function getProductGalleryVideos(locale: string, product: {
  id: string;
  slug: string;
  name: string;
  cardHoverVideoUrl?: string | null;
}, cacheSeconds: number): Promise<ProductReelVideo[]> {
  const [homepageConfig, published] = await Promise.all([
    getDynamicComponent<unknown>("video-social-preview"),
    getPublishedProductReels(product.id, cacheSeconds),
  ]);
  const config = socialVideoSchema.safeParse(homepageConfig);
  const clips = config.success
    ? config.data.items.filter((clip) => clip.videoUrl && getProductSlug(clip.productUrl) === product.slug)
    : [];
  const bundled = auriaEditVideos.filter((clip) => clip.productSlug === product.slug && !clip.relatedProduct);
  if (bundled.length) {
    const t = await getTranslations({ locale, namespace: "Homepage.media" });
    clips.push(...bundled.map((clip) => bundledVideoClip(clip, t(`clips.${clip.slug}`))));
  }

  const videos: { url: string; title: string; poster?: string }[] = clips.map(({ videoUrl, title, posterUrl }) => ({
    url: videoUrl,
    title,
    poster: posterUrl,
  }));
  if (product.cardHoverVideoUrl) videos.unshift({ url: product.cardHoverVideoUrl, title: product.name });

  const seen = new Set<string>();
  return [...published, ...videos].flatMap((video) => {
    const directUrl = directProductVideoUrl(video.url);
    if (!directUrl || seen.has(directUrl)) return [];
    seen.add(directUrl);
    return [{
      ...video,
      poster: video.poster || productVideoPosters.get(directUrl),
      id: reelId({ videoUrl: normalizeReelUrl(video.url) || video.url, socialUrl: "" }),
    }];
  });
}

function localizedLink(href: string, locale: string) {
  const localized = href.startsWith("/") && !/^\/(vi|en|th)(\/|$)/.test(href) ? `/${locale}${href}` : href;
  return getProductSlug(href) && !localized.includes("#") ? `${localized}#top` : localized;
}

async function getVideoProducts(locale: string, { ids, slugs }: { ids: string[]; slugs: string[] }) {
  if (!ids.length && !slugs.length) return [];
  const [settings, t] = await Promise.all([
    getStoreSettings(),
    getTranslations({ locale, namespace: "Homepage.productSelection" }),
  ]);
  const products = await storefrontProductCache(
    ["video-products", JSON.stringify(ids), JSON.stringify(slugs)],
    settings.productCacheSeconds,
    async () => {
      const where = { status: "ACTIVE" as const, OR: [{ id: { in: ids } }, { slug: { in: slugs } }] };
      const [cards, prices] = await Promise.all([
        prisma.product.findMany({
          where,
          select: {
            id: true, slug: true, name: true,
            images: { select: { url: true }, orderBy: { position: "asc" }, take: 1 },
          },
        }),
        prisma.productVariant.groupBy({
          by: ["productId"],
          where: { product: where, isActive: true },
          _min: { price: true },
          _max: { price: true },
        }),
      ]);
      const priceByProduct = new Map(prices.map((price) => [price.productId, price]));
      return cards.map(({ id, slug, name, images }) => {
        const price = priceByProduct.get(id);
        return { id, slug, name, image: images[0]?.url, minPrice: price?._min.price?.toString(), maxPrice: price?._max.price?.toString() };
      });
    },
  );
  return products.map(({ id, slug, name, image, minPrice, maxPrice }) => {
    const amount = minPrice === undefined ? t("contact") : formatPrice(Number(minPrice), locale, settings.currency || undefined);
    return {
      id,
      slug,
      card: {
        slug,
        href: localizedLink(`/products/${slug}`, locale),
        title: formatStorefrontProductName(name, locale),
        image,
        price: minPrice !== undefined && Number(minPrice) < Number(maxPrice) ? t("fromPrice", { price: amount }) : amount,
      } satisfies ReelProduct,
    };
  });
}

function withReelId(clip: SocialVideoClip) {
  return { ...clip, reelId: curatedReelMedia(clip)?.id };
}

export async function getHomepageVideoPreviews(locale: string): Promise<HomepageVideoFeed | null> {
  const content = await getHomepageVideoContent(locale);
  if (!content?.items.length) return null;

  return {
    heading: content.heading,
    items: content.items.map((clip) => ({
      ...withReelId(clip),
      productUrl: getProductSlug(clip.productUrl) ? "" : localizedLink(clip.productUrl, locale),
    })),
  };
}

export async function getHomepageVideoFeed(locale: string): Promise<HomepageVideoFeed | null> {
  const content = await getHomepageVideoContent(locale);
  if (!content?.items.length) return null;

  const previews = content.items.map(withReelId);
  const slugs = Array.from(new Set(content.items.flatMap(({ productUrl }) => {
    const slug = getProductSlug(productUrl);
    return slug ? [slug] : [];
  }))).sort();

  try {
    const products = await getVideoProducts(locale, { ids: [], slugs });
    const bySlug = new Map(products.map(({ slug, card }) => [slug, card]));
    const items: SocialVideoFeedItem[] = previews.map((clip) => {
      const slug = getProductSlug(clip.productUrl);
      const product = slug ? bySlug.get(slug) : undefined;
      const productUrl = localizedLink(clip.productUrl, locale);
      if (!product) return { ...clip, productUrl: slug ? "" : productUrl };

      return {
        ...clip,
        productUrl,
        product: {
          title: product.title,
          image: product.image,
          price: product.price,
        },
      };
    });

    return { heading: content.heading, items };
  } catch (error) {
    console.error("[HOMEPAGE_VIDEO_PRODUCTS]", error);
    return { ...content, items: previews.map((clip) => ({ ...clip, productUrl: localizedLink(clip.productUrl, locale) })) };
  }
}

export async function getReelEntries(locale: string) {
  const [published, curated] = await Promise.all([
    getStoreSettings().then(({ productCacheSeconds }) => getPublishedReels(productCacheSeconds)),
    getHomepageVideoContent(locale),
  ]);
  const entries = new Map<string, Omit<StorefrontReel, "products" | "views" | "likes" | "feedPosition"> & { ids: string[]; slugs: string[] }>();

  for (const reel of published) {
    const media = { videoUrl: reel.url, posterUrl: reel.poster, socialUrl: reel.socialUrl };
    const id = reelId(media);
    if (!entries.has(id)) entries.set(id, { ...media, id, title: reel.title, shortDescription: reel.shortDescription, addedAt: reel.addedAt, ids: reel.productIds, slugs: [] });
  }

  for (const clip of curated?.items ?? []) {
    const media = curatedReelMedia(clip);
    if (!media) continue;
    const { id, socialUrl } = media;
    const slug = getProductSlug(clip.productUrl);
    const existing = entries.get(id);
    if (existing) {
      existing.posterUrl ||= clip.posterUrl;
      existing.socialUrl ||= socialUrl;
      existing.shortTitle ||= clip.shortTitle;
      if (clip.openingQuestion) {
        existing.title = clip.title;
        existing.openingQuestion = clip.openingQuestion;
      }
      if (!existing.ids.length && slug && !existing.slugs.includes(slug)) existing.slugs.push(slug);
    } else {
      entries.set(id, { ...media, title: clip.title, shortTitle: clip.shortTitle, posterUrl: clip.posterUrl, openingQuestion: clip.openingQuestion, addedAt: null, ids: [], slugs: slug ? [slug] : [] });
    }
  }

  return [...entries.values()];
}

export async function getHomepageReelThumbnails(locale: string): Promise<ReelThumbnail[]> {
  const entries = await getReelEntries(locale);
  return entries.sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? ""))
    .map(({ id, title, shortTitle, posterUrl, videoUrl }) => ({
      id, title, shortTitle, posterUrl, durationSeconds: reelDurations.get(videoUrl),
    }));
}

export async function getStorefrontReels(locale: string): Promise<StorefrontReel[]> {
  const reels = await getReelEntries(locale);
  if (!reels.length) return [];
  const where = { reelId: { in: reels.map(({ id }) => id) } };
  const [cards, views, likes] = await Promise.all([
    getVideoProducts(locale, {
      ids: [...new Set(reels.flatMap(({ ids }) => ids))].sort(),
      slugs: [...new Set(reels.flatMap(({ slugs }) => slugs))].sort(),
    }),
    prisma.reelView.groupBy({
      by: ["reelId"],
      where,
      _count: { _all: true },
    }),
    prisma.reelLike.groupBy({
      by: ["reelId"],
      where,
      _count: { _all: true },
    }),
  ]);
  const byViews = new Map(views.map(({ reelId, _count }) => [reelId, _count._all]));
  const byLikes = new Map(likes.map(({ reelId, _count }) => [reelId, _count._all]));
  const byId = new Map(cards.map(({ id, card }) => [id, card]));
  const bySlug = new Map(cards.map(({ slug, card }) => [slug, card]));

  return reels.map(({ ids, slugs, ...reel }, feedPosition) => ({
    ...reel,
    durationSeconds: reelDurations.get(reel.videoUrl),
    feedPosition,
    views: byViews.get(reel.id) ?? 0,
    likes: byLikes.get(reel.id) ?? 0,
    products: [...ids.map((id) => byId.get(id)), ...slugs.map((slug) => bySlug.get(slug))]
      .filter((card) => card !== undefined),
  })).sort((a, b) => b.views - a.views);
}
