import { createHash } from "node:crypto";
import { getTranslations } from "next-intl/server";
import { auriaEditVideoDirectory, auriaEditVideos } from "@/lib/auria-edit-videos";
import { socialVideoSchema } from "@/lib/homepage-media";
import { prisma } from "@/lib/prisma";
import { REEL_PREFIX, REEL_TYPE, reelContentSchema, type Reel, type ReelMedia, type ReelsLibrary, type ReelSource } from "@/lib/reels";
import { storefrontProductCache } from "@/lib/storefront-product-cache";
import { storefrontSiteUrl } from "@/lib/storefront-seo";

const storefrontOrigin = new URL(storefrontSiteUrl).origin;

export function normalizeReelUrl(input: string | null | undefined) {
  const value = input?.trim();
  if (!value || /[\\\s]/.test(value) || !(value.startsWith("https://") || /^\/(?!\/)/.test(value))) return "";
  try {
    const url = new URL(value, storefrontOrigin);
    if (url.username || url.password) return "";
    url.hash = "";
    return url.origin === storefrontOrigin ? `${url.pathname}${url.search}` : url.href;
  } catch {
    return "";
  }
}

function productSlugFromLink(link: string) {
  const url = normalizeReelUrl(link);
  const slug = /^\/(?:(?:vi|en|th)\/)?products\/([^/?]+)\/?(?:\?|$)/.exec(url)?.[1];
  try {
    return slug ? decodeURIComponent(slug) : undefined;
  } catch {
    return undefined;
  }
}

export function reelId({ videoUrl, socialUrl }: Pick<ReelMedia, "videoUrl" | "socialUrl">) {
  return createHash("sha256").update(videoUrl || socialUrl).digest("hex");
}

export async function getReelsLibrary(locale: string): Promise<ReelsLibrary> {
  const [products, homepage, managed, t] = await Promise.all([
    prisma.product.findMany({
      select: {
        id: true, name: true, slug: true, cardHoverVideoUrl: true,
        images: { select: { url: true }, orderBy: { position: "asc" }, take: 1 },
        variants: { select: { sku: true }, where: { isActive: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.dynamicComponent.findUnique({ where: { code: "video-social-preview" }, select: { content: true } }),
    prisma.dynamicComponent.findMany({
      where: { type: REEL_TYPE, code: { startsWith: REEL_PREFIX } },
      select: { code: true, name: true, isActive: true, content: true },
      orderBy: { updatedAt: "desc" },
    }),
    getTranslations({ locale, namespace: "Homepage.media" }),
  ]);
  const bySlug = new Map(products.map(({ slug, id }) => [slug, id]));
  const productIds = new Set(bySlug.values());
  const discovered = new Map<string, Reel>();

  function addSource(reel: Omit<Reel, "id" | "saved" | "sources" | "published" | "uploaded">, source: ReelSource) {
    if (!reel.videoUrl && !reel.socialUrl) return;
    const media = { ...reel, uploaded: false };
    const id = reelId(media);
    const stored = discovered.get(id);
    if (!stored) {
      discovered.set(id, { ...media, id, sources: [source], saved: false, published: false });
      return;
    }
    if (!stored.sources.includes(source)) stored.sources.push(source);
    stored.productIds = Array.from(new Set([...stored.productIds, ...reel.productIds]));
    stored.posterUrl ||= reel.posterUrl;
    stored.socialUrl ||= reel.socialUrl;
  }

  const homepageConfig = socialVideoSchema.safeParse(homepage?.content);
  for (const clip of homepageConfig.success ? homepageConfig.data.items : []) {
    const tag = bySlug.get(productSlugFromLink(clip.productUrl) ?? "");
    addSource({
      title: clip.title,
      videoUrl: normalizeReelUrl(clip.videoUrl),
      posterUrl: normalizeReelUrl(clip.posterUrl),
      socialUrl: normalizeReelUrl(clip.socialUrl),
      productIds: tag ? [tag] : [],
    }, "homepage");
  }

  for (const clip of auriaEditVideos) {
    const base = `${auriaEditVideoDirectory}/${clip.slug}`;
    const tag = bySlug.get(clip.productSlug);
    addSource({
      title: t(`clips.${clip.slug}`), videoUrl: `${base}.mp4`, posterUrl: `${base}.webp`,
      socialUrl: "", productIds: tag ? [tag] : [],
    }, "bundled");
  }

  for (const product of products) {
    const videoUrl = normalizeReelUrl(product.cardHoverVideoUrl);
    if (!videoUrl || new URL(videoUrl, storefrontOrigin).hostname === "banhang.shopee.vn") continue;
    addSource({
      title: product.name.slice(0, 120), videoUrl, posterUrl: normalizeReelUrl(product.images[0]?.url),
      socialUrl: "", productIds: [product.id],
    }, "product");
  }

  const saved: Reel[] = [];
  for (const row of managed) {
    const content = reelContentSchema.safeParse(row.content);
    if (!content.success) continue;
    const id = row.code.slice(REEL_PREFIX.length);
    const original = discovered.get(id);
    discovered.delete(id);
    const sources = original?.sources ?? [];
    saved.push({
      ...content.data,
      id,
      sources: content.data.uploaded ? ["uploaded", ...sources] : sources,
      title: row.name,
      productIds: content.data.productIds.filter((id) => productIds.has(id)),
      published: row.isActive,
      saved: true,
    });
  }

  return {
    reels: [...saved, ...discovered.values()],
    products: products.map(({ id, name, slug, variants }) => ({
      id, name, slug, skus: Array.from(new Set(variants.map(({ sku }) => sku).filter((sku): sku is string => Boolean(sku)))),
    })),
  };
}

export function getPublishedReels(cacheSeconds: number) {
  return storefrontProductCache(["published-reels-v4"], cacheSeconds, async () => {
    const rows = await prisma.dynamicComponent.findMany({
      where: { type: REEL_TYPE, code: { startsWith: REEL_PREFIX }, isActive: true },
      select: { name: true, content: true, createdAt: true },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    });
    return rows.flatMap(({ name, content, createdAt }) => {
      const result = reelContentSchema.safeParse(content);
      if (!result.success) return [];
      const { videoUrl, posterUrl, socialUrl, productIds, shortDescription } = result.data;
      const url = normalizeReelUrl(videoUrl);
      if (!url) return [];
      return [{ url, title: name, shortDescription, poster: normalizeReelUrl(posterUrl), socialUrl: normalizeReelUrl(socialUrl), productIds, addedAt: createdAt.toISOString() }];
    });
  });
}

export async function getPublishedProductReels(productId: string, cacheSeconds: number) {
  try {
    const reels = await getPublishedReels(cacheSeconds);
    return reels.flatMap(({ productIds, url, title, poster }) =>
      productIds.includes(productId) ? [{ url, title, poster }] : [],
    );
  } catch (error) {
    console.error("[PUBLISHED_REELS]", error);
    return [];
  }
}
