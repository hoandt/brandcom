import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { DEFAULT_TENANT_ID } from "@/lib/store-settings";
import { storefrontCache } from "@/lib/storefront-cache";
import { getBogoVariantIds, isBogoBenefit } from "./bogo";

export async function getPublicOffers() {
  const now = new Date();
  const vouchers = await storefrontCache(`active-vouchers:${DEFAULT_TENANT_ID}`, 30, () =>
    prisma.voucher.findMany({
      where: { tenantId: DEFAULT_TENANT_ID, status: "active", startsAt: { lte: now }, endsAt: { gt: now } },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        benefit: true,
        minimumCartSubtotal: true,
        endsAt: true,
        productIds: true,
        totalUsageLimit: true,
        consumedQuantity: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    })
  );

  return vouchers
    .filter((voucher) => voucher.endsAt > now && (voucher.totalUsageLimit === null || voucher.consumedQuantity < voucher.totalUsageLimit))
    .flatMap(({ id, code, name, description, minimumCartSubtotal, productIds, benefit, endsAt }) => {
      if (typeof benefit === "string") {
        try {
          benefit = JSON.parse(benefit);
        } catch {
          return [];
        }
      }
      return [{
        id,
        code,
        name,
        description,
        minimumCartSubtotal,
        productIds,
        benefit,
        endsAt: endsAt.toISOString(),
      }];
    });
}

export const getBogoCardVariants = cache(async (offerId?: string): Promise<ReadonlySet<string>> => {
  const eligible = new Set<string>();
  try {
    const offers = await getPublicOffers();
    const scopes = offers.flatMap(({ id, benefit, productIds }) => {
      if ((offerId && id !== offerId) || !productIds.length ||
          !isBogoBenefit(benefit) || benefit.type !== "cheapest_free") return [];
      const variantIds = getBogoVariantIds(benefit);
      return [{ productIds, variantIds }];
    });
    if (!scopes.length) return eligible;

    const variants = await prisma.productVariant.findMany({
      where: {
        isActive: true,
        stock: { gt: 0 },
        price: { gt: 0 },
        product: { status: "ACTIVE" },
        OR: scopes.map(({ productIds, variantIds }) => ({
          productId: { in: productIds },
          ...(variantIds ? { id: { in: [...variantIds] } } : {}),
        })),
      },
      select: { id: true, productId: true, stock: true },
    });

    for (const { productIds, variantIds } of scopes) {
      const available = variants.filter(({ id, productId }) =>
        productIds.includes(productId) && (!variantIds || variantIds.includes(id)));
      if (available.length >= 2 || (available[0]?.stock ?? 0) >= 2) {
        for (const { id } of available) eligible.add(id);
      }
    }
  } catch (error) {
    console.error("[STOREFRONT_BOGO_BADGES]", error);
  }
  return eligible;
});
