import { z } from "zod";

export const PRODUCT_PROMOTION_CODE = "product-promotion";
export const PRODUCT_PROMOTION_NAME = "Product Page Promotions";

const text = (max: number) => z.string().trim().max(max);
const line = (max: number) => text(max).min(1);
const settingsSchema = z.object({
  enabled: z.boolean().optional(),
  offerSpotlight: z.boolean().optional(),
  stickyBar: z.boolean().optional(),
  cartDrawer: z.boolean().optional(),
  bundleUpgrade: z.boolean().optional(),
  defaultVariant: z.enum(["first", "best-value"]).optional(),
  galleryLeadImage: z.number().int().min(1).max(50).optional(),
  // Existing saved components may include this legacy field.
  lowStockThreshold: z.number().int().min(0).max(100).optional(),
  announcement: text(180).optional(),
  purchaseCue: text(180).optional(),
  flashVoucherCode: text(80).optional(),
  expressShipping: z.object({
    cutoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a cutoff time in HH:mm format."),
    area: line(80),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  }).nullable().optional(),
  liveViewers: z.boolean().optional(),
  purchaseToast: z.boolean().optional(),
  intro: text(500).optional(),
  benefits: z.array(text(80)).transform((lines) => lines.filter(Boolean)).pipe(z.array(z.string()).max(6)).optional(),
  trustLabels: z.array(text(80)).transform((lines) => lines.filter(Boolean)).pipe(z.array(z.string()).max(3)).optional(),
  returnPolicy: text(1000).optional(),
  threePairIncludedGift: text(120).optional(),
  buyXGetY: z.object({
    buyPairs: z.number().int().min(1).max(998),
    giftPairs: z.number().int().min(1).max(998),
  }).strict().refine(({ buyPairs, giftPairs }) => buyPairs + giftPairs <= 999).nullable().optional(),
  comparison: z.object({
    title: line(150),
    rows: z.array(z.object({
      label: line(80),
      auria: line(240),
      alternative: line(240),
    })).min(1).max(8),
  }).nullable().optional(),
}).strict();

export const productPromotionSchema = z.object({
  defaults: settingsSchema,
  products: z.array(z.object({
    slug: z.string().trim().min(1).max(180).regex(/^[\p{L}\p{N}_-]+$/u, "Enter the product slug from its URL."),
    settings: settingsSchema,
  }).strict()).max(500),
}).strict().superRefine(({ products }, ctx) => {
  const seen = new Set<string>();
  products.forEach(({ slug }, index) => {
    if (seen.has(slug)) ctx.addIssue({
      code: "custom",
      path: ["products", index, "slug"],
      message: "This product already has an override.",
    });
    seen.add(slug);
  });
});

export type PromotionSettings = z.infer<typeof settingsSchema>;
export type ProductPromotionConfig = z.infer<typeof productPromotionSchema>;
export type ProductPromotion = PromotionSettings & {
  enabled: boolean;
  stickyBar: boolean;
  cartDrawer: boolean;
  bundleUpgrade: boolean;
  defaultVariant: "first" | "best-value";
};

export function resolveProductPromotion(config: ProductPromotionConfig, slug: string): ProductPromotion {
  return {
    enabled: true,
    stickyBar: true,
    cartDrawer: true,
    bundleUpgrade: true,
    defaultVariant: "best-value",
    ...config.defaults,
    ...config.products.find((product) => product.slug === slug)?.settings,
  };
}

export function validateProductPromotion(content: unknown) {
  const result = productPromotionSchema.safeParse(content);
  if (result.success) return { content: result.data };

  const issue = result.error.issues[0];
  return { error: `${issue.path.join(".") || "content"} — ${issue.message}` };
}
