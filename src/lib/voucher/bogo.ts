export type BogoOffer = {
  benefit: unknown;
  minimumCartSubtotal: number | null;
  endsAt: string | Date;
  eligibleVariantIds?: readonly string[];
  eligibleRewardVariantIds?: readonly string[];
};

type Line = { variantId: string; price: number; quantity: number };

export function isBogoBenefit(benefit: unknown): benefit is {
  scope: "bogo";
  type: "cheapest_free" | "reward_percentage";
  variantIds?: unknown;
} {
  return !!benefit && typeof benefit === "object"
    && "scope" in benefit && benefit.scope === "bogo"
    && "type" in benefit && (benefit.type === "cheapest_free" || benefit.type === "reward_percentage");
}

export function getBogoReward(benefit: unknown) {
  if (!isBogoBenefit(benefit) || benefit.type !== "reward_percentage" ||
      !("value" in benefit) || typeof benefit.value !== "number" ||
      !Number.isInteger(benefit.value) || benefit.value < 1 || benefit.value > 100 ||
      !("rewardVariantIds" in benefit)) return;
  const ids = benefit.rewardVariantIds;
  if (!isVariantIdList(ids) || !ids.length) return;
  return { percentage: benefit.value, variantIds: ids };
}

function isVariantIdList(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.every(id => typeof id === "string" && id.trim());
}

export function getBogoVariantIds(benefit: unknown): readonly string[] | undefined {
  if (!isBogoBenefit(benefit) || !("variantIds" in benefit)) return;
  const ids = benefit.variantIds;
  return isVariantIdList(ids) ? ids : [];
}

export function getBogoDiscount(offers: readonly BogoOffer[], items: readonly Line[], subtotal: number, now = Date.now()) {
  return getBestBogoDiscount(offers, items, subtotal, now).discount;
}

export function getBestBogoDiscount<T extends BogoOffer>(
  offers: readonly T[], items: readonly Line[], subtotal: number, now = Date.now(),
) {
  let best: { discount: number; offer?: T } = { discount: 0 };
  const lines = items.filter(({ price, quantity }) =>
    Number.isSafeInteger(quantity) && quantity >= 1 && Number.isFinite(price) && price >= 0)
    .sort((a, b) => b.price - a.price);

  for (const offer of offers) {
    if (!isBogoBenefit(offer.benefit) || !(new Date(offer.endsAt).getTime() > now) ||
      subtotal < (offer.minimumCartSubtotal ?? 0) || !offer.eligibleVariantIds?.length) continue;

    const scopedIds = getBogoVariantIds(offer.benefit);
    const eligible = new Set(offer.eligibleVariantIds.filter(id => !scopedIds || scopedIds.includes(id)));
    const triggers = lines.filter(({ variantId }) => eligible.has(variantId));
    const discount = offer.benefit.type === "reward_percentage"
      ? getRewardDiscount(offer, scopedIds, triggers, lines)
      : getCheapestFreeDiscount(triggers);
    if (discount > best.discount) best = { discount, offer };
  }
  return best;
}

export function getRewardUnitDiscount(price: number, percentage: number) {
  return percentage === 100 ? price : Math.floor(price * percentage / 100);
}

function getRewardDiscount(
  offer: BogoOffer, triggerIds: readonly string[] | undefined, triggers: Line[], lines: Line[],
) {
  const reward = getBogoReward(offer.benefit);
  if (!reward || !triggerIds?.length || !offer.eligibleRewardVariantIds?.length) return 0;
  const rewardIds = new Set(reward.variantIds);
  const triggerSet = new Set(triggerIds);
  const eligibleRewards = new Set(offer.eligibleRewardVariantIds);
  let remaining = triggers.reduce((total, item) => total + item.quantity, 0);
  let savings = 0;
  for (const item of lines) {
    if (!remaining) break;
    if (!rewardIds.has(item.variantId) || !eligibleRewards.has(item.variantId) || triggerSet.has(item.variantId)) continue;
    const quantity = Math.min(remaining, item.quantity);
    savings += quantity * getRewardUnitDiscount(item.price, reward.percentage);
    remaining -= quantity;
  }
  return savings;
}

function getCheapestFreeDiscount(lines: Line[]) {
  let units = 0;
  let savings = 0;
  for (const { price, quantity } of lines) {
    const free = Math.floor((units + quantity) / 2) - Math.floor(units / 2);
    savings += free * price;
    units += quantity;
  }
  return savings;
}
