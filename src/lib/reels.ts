import { z } from "zod";

export const REEL_TYPE = "reel";
export const REEL_PREFIX = `${REEL_TYPE}:`;
export const REEL_MAX_BYTES = 20 * 1024 * 1024;
export const REEL_MAX_PRODUCTS = 30;
export const REEL_MAX_DESCRIPTION_LENGTH = 160;
export const REEL_VIDEO_TYPES = ["video/mp4", "video/webm"] as const;

const reelShortDescriptionSchema = z.string().trim().max(REEL_MAX_DESCRIPTION_LENGTH).optional();

export const reelDetailsSchema = z.object({
  title: z.string().trim().min(1).max(120),
  shortDescription: reelShortDescriptionSchema,
  productIds: z.array(z.string().min(1).max(100)).max(REEL_MAX_PRODUCTS),
  published: z.boolean(),
}).refine(({ productIds, published }) =>
  new Set(productIds).size === productIds.length && (!published || productIds.length > 0),
);

export const reelMediaSchema = z.object({
  videoUrl: z.string().max(4096),
  posterUrl: z.string().max(4096),
  socialUrl: z.string().max(4096),
  uploaded: z.boolean(),
});

export const reelContentSchema = reelMediaSchema.extend({
  productIds: z.array(z.string()),
  shortDescription: reelShortDescriptionSchema,
});

export type ReelMedia = z.infer<typeof reelMediaSchema>;
export type ReelDetails = z.infer<typeof reelDetailsSchema>;
export type ReelSource = "bundled" | "homepage" | "product" | "uploaded";
export type Reel = ReelMedia & ReelDetails & {
  id: string;
  sources: ReelSource[];
  saved: boolean;
};

export type ReelsLibrary = {
  reels: Reel[];
  products: { id: string; name: string; slug: string; skus: string[] }[];
};

export type ReelProduct = {
  slug: string;
  href: string;
  title: string;
  price: string;
  image?: string;
};

export type ProductReelVideo = { id: string; url: string; title: string; poster?: string };

export type ProductReelsScope = { product: ReelProduct; videos: readonly ProductReelVideo[] };

export type StorefrontReel = {
  id: string;
  title: string;
  shortTitle?: string;
  shortDescription?: string;
  openingQuestion?: string;
  durationSeconds?: number;
  videoUrl: string;
  posterUrl: string;
  socialUrl: string;
  addedAt: string | null;
  feedPosition: number;
  views: number;
  likes: number;
  products: ReelProduct[];
};

export type ReelThumbnail = Pick<StorefrontReel, "id" | "title" | "shortTitle" | "posterUrl" | "durationSeconds">;

export type ReelVariant = {
  id: string;
  name: string;
  sku: string;
  price: number;
  stock: number;
  imageUrl: string | null;
};

export type ReelPurchaseProduct = {
  slug: string;
  name: string;
  image?: string;
  variants: ReelVariant[];
};

export type ReelPurchase = {
  product: ReelPurchaseProduct;
  suggestion: ReelPurchaseProduct | null;
  rating: { average: number; total: number } | null;
  currency: string;
  sizeGuide: ReelSizeGuideEntry[];
};

export type ReelPurchaseDetails = Omit<ReelPurchase, "suggestion">;

export type ReelSizeGuideEntry = {
  size: string;
  kind: "length" | "fit";
  measurement: string;
};
