import { prisma } from "@/lib/prisma";
import { getBogoReward, getBogoVariantIds } from "./bogo";

export async function getCartProductIds(variantIds: string[]) {
  if (!variantIds.length) return new Set<string>();

  const variants = await prisma.productVariant.findMany({
    where: { id: { in: [...new Set(variantIds)] } },
    select: { productId: true },
  });
  return new Set(variants.map(({ productId }) => productId));
}

export async function getOfferCartVariants(variantIds: string[]) {
  return prisma.productVariant.findMany({
    where: { id: { in: variantIds } },
    select: { id: true, productId: true, price: true, isActive: true, product: { select: { status: true } } },
  });
}

type OfferCartVariant = Awaited<ReturnType<typeof getOfferCartVariants>>[number];

export function getBogoCartEligibility(productIds: string[], variants: OfferCartVariant[], benefit: unknown) {
  const eligible = new Set(productIds);
  const scopedIds = getBogoVariantIds(benefit);
  const rewards = getBogoReward(benefit);
  const active = variants.filter(({ product, isActive }) => isActive && product.status === "ACTIVE");
  return {
    eligibleVariantIds: active.filter(({ id, productId }) =>
      eligible.has(productId) && (!scopedIds || scopedIds.includes(id))).map(({ id }) => id),
    eligibleRewardVariantIds: rewards ? active.filter(({ id }) => rewards.variantIds.includes(id)).map(({ id }) => id) : undefined,
  };
}
