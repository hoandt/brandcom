import { prisma } from "@/lib/prisma";
import { getBogoReward, getBogoVariantIds, isBogoBenefit } from "./bogo";

export async function validateBogoSettings({
  benefit, productIds, startsAt, endsAt, totalUsageLimit, usagePerCustomer,
}: {
  benefit: unknown;
  productIds: unknown;
  startsAt: string | Date;
  endsAt: string | Date;
  totalUsageLimit: unknown;
  usagePerCustomer: unknown;
}) {
  if (!benefit || typeof benefit !== "object" || !("scope" in benefit) || benefit.scope !== "bogo") return;
  if (!isBogoBenefit(benefit)) return "Invalid Buy 1 Get 1 benefit.";
  if (!Array.isArray(productIds) || !productIds.length || productIds.some(id => typeof id !== "string" || !id.trim())) {
    return "Select at least one eligible product.";
  }
  if (!(new Date(startsAt).getTime() < new Date(endsAt).getTime())) return "End time must be after the start time.";
  if (totalUsageLimit != null || usagePerCustomer != null) return "Buy 1 Get 1 applies automatically and does not use voucher redemption limits.";

  const ids = [...new Set<string>(productIds)];
  const count = await prisma.product.count({ where: { id: { in: ids } } });
  if (count !== ids.length) return "One or more selected products no longer exist.";

  const variantIds = getBogoVariantIds(benefit);
  if (benefit.type === "reward_percentage") {
    const reward = getBogoReward(benefit);
    if (!variantIds?.length || !reward) return "Choose qualifying SKUs, reward SKUs, and a whole percentage from 1 to 100.";
    if (reward.variantIds.some(id => variantIds.includes(id))) return "A SKU can only be a qualifying item or a reward in the same offer.";
    const rewardIds = [...new Set(reward.variantIds)];
    const rewardCount = await prisma.productVariant.count({ where: { id: { in: rewardIds }, isActive: true } });
    if (rewardCount !== rewardIds.length) return "One or more reward SKUs are inactive or unavailable.";
  }
  if (variantIds) {
    if (!variantIds.length) return "Select at least one eligible SKU.";
    const variants = await prisma.productVariant.findMany({
      where: { id: { in: [...variantIds] }, productId: { in: ids }, isActive: true },
      select: { productId: true },
    });
    if (variants.length !== new Set(variantIds).size || new Set(variants.map(({ productId }) => productId)).size !== ids.length) {
      return "Select at least one active SKU for each eligible product.";
    }
  }
}
