import type { VoucherBenefit } from "./calculator";

export type ShippingDiscountOffer = {
  id?: string;
  code?: string;
  name?: string;
  benefit: unknown;
  minimumCartSubtotal: number | null;
  endsAt: string | Date;
};

type ShippingBenefit = Extract<VoucherBenefit, { scope: "shipping" }>;

export function getAutomaticShippingBenefit(value: unknown): ShippingBenefit | undefined {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return;
    }
  }
  if (!value || typeof value !== "object") return;

  const benefit = value as Partial<ShippingBenefit>;
  if (benefit.scope !== "shipping" || benefit.isAutomatic === false) return;
  if (benefit.type === "free_shipping") return benefit as ShippingBenefit;
  if (
    benefit.type === "fixed_amount" &&
    typeof benefit.value === "number" &&
    Number.isFinite(benefit.value) &&
    benefit.value > 0
  ) {
    return benefit as ShippingBenefit;
  }
  return;
}

export function isAutomaticShippingBenefit(value: unknown): boolean {
  return Boolean(getAutomaticShippingBenefit(value));
}

export function getAutomaticShippingDiscount<T extends ShippingDiscountOffer>(
  offers: T[],
  {
    subtotal,
    shippingFee,
    now = Date.now(),
  }: {
    subtotal: number;
    shippingFee: number;
    now?: number;
  },
): { discount: number; offer?: T; benefit?: ShippingBenefit } {
  if (!Number.isFinite(shippingFee) || shippingFee <= 0) return { discount: 0 };

  let best: { discount: number; offer?: T; benefit?: ShippingBenefit } = { discount: 0 };

  for (const offer of offers) {
    if (!(new Date(offer.endsAt).getTime() > now) || subtotal < (offer.minimumCartSubtotal ?? 0)) {
      continue;
    }
    const benefit = getAutomaticShippingBenefit(offer.benefit);
    if (!benefit) continue;

    const discount =
      benefit.type === "free_shipping"
        ? shippingFee
        : Math.min(shippingFee, benefit.value);

    if (discount > best.discount) {
      best = { discount, offer, benefit };
    }
  }

  return best;
}
