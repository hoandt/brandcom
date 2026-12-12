import type { VoucherBenefit } from "./calculator";

export type PaymentDiscountOffer = {
  benefit: unknown;
  minimumCartSubtotal: number | null;
  endsAt: string | Date;
};

type PaymentBenefit = Extract<VoucherBenefit, { scope: "payment" }>;

export function getAutomaticPaymentBenefit(value: unknown): PaymentBenefit | undefined {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return;
    }
  }
  if (!value || typeof value !== "object") return;

  const benefit = value as Partial<PaymentBenefit>;
  if (benefit.scope !== "payment" || benefit.isAutomatic === false) return;
  if (benefit.type !== "fixed_amount" && benefit.type !== "percentage") return;
  if (typeof benefit.value !== "number" || !Number.isFinite(benefit.value) || benefit.value <= 0) return;
  if (benefit.paymentMethod && !["all_online", "vnpay", "cod"].includes(benefit.paymentMethod)) return;

  return benefit as PaymentBenefit;
}

export function getAutomaticPaymentDiscount(offers: PaymentDiscountOffer[], {
  method,
  subtotal,
  remainingSubtotal = subtotal,
}: {
  method: "online" | "cod";
  subtotal: number;
  remainingSubtotal?: number;
}) {
  const now = Date.now();
  if (remainingSubtotal <= 0) return 0;

  for (const offer of offers) {
    if (!(new Date(offer.endsAt).getTime() > now) || subtotal < (offer.minimumCartSubtotal ?? 0)) continue;
    const benefit = getAutomaticPaymentBenefit(offer.benefit);
    if (!benefit || (benefit.paymentMethod === "cod") !== (method === "cod")) continue;

    let discount = benefit.value;
    if (benefit.type === "percentage") {
      discount = Math.round(subtotal * benefit.value / 100);
      if (benefit.maxDiscountAmount && benefit.maxDiscountAmount > 0) {
        discount = Math.min(discount, benefit.maxDiscountAmount);
      }
    }
    if (discount > 0) return Math.min(remainingSubtotal, discount);
  }

  return 0;
}
