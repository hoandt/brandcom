import { GRAB_CARRIER } from "@/lib/shipping/carrier-availability";
import type { VoucherBenefit } from "./calculator";

export const INSTANT_SHIPPING_SERVICE_TYPE = 2;

export type ShippingDiscountOffer = {
  id?: string;
  code?: string;
  name?: string;
  benefit: unknown;
  minimumCartSubtotal: number | null;
  endsAt: string | Date;
};

type ShippingBenefit = Extract<VoucherBenefit, { scope: "shipping" }>;

function normalizeCarrier(carrier?: string | null): string | undefined {
  const normalized = carrier?.trim().toLowerCase();
  return normalized || undefined;
}

export function isInstantShipping({
  carrier,
  serviceType,
}: {
  carrier?: string | null;
  serviceType?: number | null;
}): boolean {
  if (serviceType === INSTANT_SHIPPING_SERVICE_TYPE) return true;
  return normalizeCarrier(carrier) === GRAB_CARRIER;
}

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
  if (benefit.carrier !== undefined && typeof benefit.carrier !== "string") return;
  if (benefit.type === "free_shipping") return benefit as ShippingBenefit;
  if (
    benefit.type === "flat_rate" &&
    typeof benefit.value === "number" &&
    Number.isFinite(benefit.value) &&
    benefit.value >= 0
  ) {
    return benefit as ShippingBenefit;
  }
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

export function matchesShippingCarrier(
  benefit: Pick<ShippingBenefit, "type" | "carrier">,
  {
    carrier,
    serviceType,
    isInstant = false,
  }: {
    carrier?: string | null;
    serviceType?: number | null;
    isInstant?: boolean;
  },
): boolean {
  const requiredCarrier = normalizeCarrier(benefit.carrier);
  if (requiredCarrier) {
    const selectedCarrier = normalizeCarrier(carrier);
    return Boolean(selectedCarrier && selectedCarrier === requiredCarrier);
  }

  const instantDelivery = isInstant || isInstantShipping({ carrier, serviceType });
  if (benefit.type === "free_shipping" && instantDelivery) return false;

  return true;
}

export function getAutomaticShippingDiscount<T extends ShippingDiscountOffer>(
  offers: T[],
  {
    subtotal,
    shippingFee,
    isInstant = false,
    carrier,
    serviceType,
    now = Date.now(),
  }: {
    subtotal: number;
    shippingFee: number;
    isInstant?: boolean;
    carrier?: string | null;
    serviceType?: number | null;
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
    if (!matchesShippingCarrier(benefit, { carrier, serviceType, isInstant })) continue;

    const discount =
      benefit.type === "free_shipping"
        ? shippingFee
        : benefit.type === "flat_rate"
          ? Math.max(0, shippingFee - benefit.value)
          : Math.min(shippingFee, benefit.value);

    if (discount > best.discount) {
      best = { discount, offer, benefit };
    }
  }

  return best;
}
