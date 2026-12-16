"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, Gift, Package, Ticket, Truck } from "lucide-react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { GRAB_CARRIER } from "@/lib/shipping/carrier-availability";
import { formatPrice } from "@/lib/utils";
import type { VoucherBenefit } from "@/lib/voucher/calculator";
import { isAutomaticShippingBenefit } from "@/lib/voucher/shipping-discount";
import { offerCopy as t } from "@/lib/voucher/overview-copy";
import { OfferCountdown } from "./offer-countdown";

export type OverviewCoupon = {
  code: string;
  benefit: Extract<VoucherBenefit, { scope: "cart" | "shipping" }>;
  minimumCartSubtotal: number | null;
  productIds: string[];
  endsAt: string;
};

export type OverviewBundle = {
  pairs: number;
  paidPairs?: number;
  giftName?: string;
  selected: boolean;
  select: () => void;
};

const percentFormat = new Intl.NumberFormat("vi", { style: "percent", maximumFractionDigits: 2 });

export function ProductOffersOverview({
  currency,
  cartSubtotal,
  productInCart,
  selection,
  coupons = [],
  bundle,
  cue,
  countdown,
}: {
  currency: string;
  cartSubtotal: number;
  productInCart: boolean;
  selection?: { price: number; isBundle: boolean };
  coupons?: OverviewCoupon[];
  bundle?: OverviewBundle;
  cue?: string;
  countdown?: { code: string; endsAt: string; onExpire: (endsAt: string) => void };
}) {
  const heading = useId();
  const benefits = useTranslations("ProductOffer.purchaseBenefits");
  const [copyStatus, setCopyStatus] = useState<{ code: string; copied: boolean }>();

  useEffect(() => {
    if (!copyStatus?.copied) return;
    const reset = window.setTimeout(() => setCopyStatus(undefined), 2000);
    return () => window.clearTimeout(reset);
  }, [copyStatus]);

  if (!coupons.length && !bundle) return null;

  const money = (amount: number) => formatPrice(amount, "vi", currency);
  const minimum = (coupon: OverviewCoupon) => coupon.minimumCartSubtotal ?? 0;
  const hasEligibleProduct = (coupon: OverviewCoupon) => !coupon.productIds?.length || productInCart;
  const freeShipping = coupons
    .filter(({ benefit }) => benefit.type === "free_shipping")
    .sort((a, b) => Number(hasEligibleProduct(b) && minimum(b) <= cartSubtotal)
      - Number(hasEligibleProduct(a) && minimum(a) <= cartSubtotal) || minimum(a) - minimum(b))[0];
  const orderedCoupons = freeShipping ? [freeShipping, ...coupons.filter((coupon) => coupon !== freeShipping)] : coupons;
  const shippingMinimum = freeShipping ? minimum(freeShipping) : 0;
  const shippingGap = Math.max(0, shippingMinimum - cartSubtotal);
  const cartQualifies = Boolean(freeShipping && hasEligibleProduct(freeShipping) &&
    (cartSubtotal > 0 || productInCart) && shippingGap === 0);
  const selectionQualifies = Boolean(freeShipping && selection && selection.price >= shippingMinimum);
  const BundleIcon = bundle?.paidPairs || bundle?.giftName ? Gift : Package;

  function benefitText(benefit: OverviewCoupon["benefit"]) {
    if (benefit.type === "free_shipping") return t("freeShipping");
    if (benefit.scope === "shipping" && benefit.type === "flat_rate") {
      return benefit.carrier?.trim().toLowerCase() === GRAB_CARRIER
        ? t("grabFlatShipping", { amount: money(benefit.value) })
        : t("flatShipping", { amount: money(benefit.value) });
    }
    if (benefit.scope === "shipping") return t("shippingDiscount", { amount: money(benefit.value) });
    if (benefit.type === "fixed_amount") return t("discount", { amount: money(benefit.value) });
    return t("discount", { amount: percentFormat.format(benefit.value / 100) });
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopyStatus({ code, copied: true });
    } catch {
      setCopyStatus({ code, copied: false });
    }
  }

  function eligibilityText(coupon: OverviewCoupon) {
    if (coupon === freeShipping) {
      if (cartQualifies) return t("shippingQualified");
      if (selectionQualifies) return t(selection?.isBundle ? "shippingBundleQualifies" : "shippingSelectionQualifies");
    }
    if (!hasEligibleProduct(coupon)) return t("requiresProduct");
    const gap = Math.max(0, minimum(coupon) - cartSubtotal);
    if (gap > 0 && cartSubtotal > 0) {
      return t(coupon.benefit.type === "free_shipping" ? "shippingGap" : "couponGap", { amount: money(gap) });
    }
  }

  const couponRows = orderedCoupons.length > 0 && (
    <ul lang="vi" role="list" className="m-0 grid list-none divide-y divide-border p-0">
      {orderedCoupons.map((coupon) => {
        const { code, benefit } = coupon;
        const qualifies = coupon === freeShipping && (cartQualifies || selectionQualifies);
        const offerMinimum = minimum(coupon);
        const label = benefit.type === "free_shipping" && !qualifies && offerMinimum > 0
          ? t("freeShippingMinimum", { amount: money(offerMinimum) })
          : benefitText(benefit);
        const mobileLabel = benefit.type === "free_shipping" && offerMinimum > 0
          ? t("freeShippingMinimum", {
            amount: currency === "VND" && offerMinimum % 1000 === 0
              ? `${(offerMinimum / 1000).toLocaleString("vi")}k`
              : money(offerMinimum),
          })
          : null;
        const eligibility = eligibilityText(coupon);
        const Icon = benefit.scope === "shipping" ? Truck : Ticket;
        const isAutomatic = isAutomaticShippingBenefit(benefit);
        const copied = copyStatus?.code === code && copyStatus.copied;
        const CopyIcon = copied ? Check : Copy;

        return (
          <li key={code} className="flex min-w-0 items-center gap-2 px-1 py-0.5">
            <Icon className="size-4 shrink-0" strokeWidth={1.7} aria-hidden="true" />
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
              <Popover>
                <PopoverTrigger
                  aria-label={t("detailsLabel", { offer: label })}
                  className="inline-flex min-h-9 min-w-0 max-w-full items-center rounded-sm text-left text-xs leading-snug font-medium text-foreground underline decoration-foreground/30 decoration-dotted underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <span className={mobileLabel ? "hidden lg:inline" : undefined}>{label}</span>
                  {mobileLabel && <span className="lg:hidden">{mobileLabel}</span>}
                </PopoverTrigger>
                <PopoverContent lang="vi" align="start" className="w-fit max-w-[min(16rem,calc(100vw-1rem))] gap-1 rounded-md px-2.5 py-2 text-xs leading-4 shadow-sm">
                  <PopoverTitle className="m-0 font-sans text-xs leading-4 font-semibold tracking-normal text-foreground">
                    {benefitText(benefit)}
                  </PopoverTitle>
                  {offerMinimum > 0 && <p className="m-0">{t("minimumOrder", { amount: money(offerMinimum) })}</p>}
                  {benefit.type === "percentage" && benefit.maxDiscountAmount ? (
                    <p className="m-0">{t("discountCap", { amount: money(benefit.maxDiscountAmount) })}</p>
                  ) : null}
                  {eligibility && <p className="m-0 text-muted-foreground" aria-live="polite">{eligibility}</p>}
                  <p className="m-0 text-muted-foreground">
                    {isAutomatic
                      ? t("redeemAutomatic")
                      : t.rich("redeemCode", {
                        code,
                        voucher: (text) => <code className="select-all [overflow-wrap:anywhere] font-semibold text-foreground">{text}</code>,
                      })}
                  </p>
                </PopoverContent>
              </Popover>
              {countdown?.code === code && (
                <OfferCountdown key={countdown.endsAt} endsAt={countdown.endsAt} onExpire={countdown.onExpire} />
              )}
            </div>
            {isAutomatic ? (
              <span className="inline-flex min-h-7 shrink-0 items-center rounded-sm bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                {t("automaticBadge")}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void copyCode(code)}
                aria-label={t("copyCodeLabel", { code })}
                className="inline-flex min-h-9 max-w-[64%] shrink-0 items-center gap-1.5 rounded-sm border border-primary/20 bg-primary/5 px-1.5 py-1 text-left text-xs leading-snug font-medium text-primary transition-colors hover:border-primary/55 focus-visible:outline-2 focus-visible:outline-primary"
              >
                <code className="min-w-0 [overflow-wrap:anywhere] font-semibold">{code}</code>
                <span className="grid size-4 shrink-0 place-items-center" aria-hidden="true">
                  <CopyIcon className="size-3.5" />
                </span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
  const bundleRow = bundle && (
    <section lang="vi" aria-label={t("bundleLabel")} className="flex min-w-0 items-center gap-2 px-1 py-1">
      <BundleIcon className="mt-0.5 size-4 text-muted-foreground" strokeWidth={1.6} aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        {(bundle.paidPairs || bundle.giftName) && (
          <h3 className="m-0 font-sans text-sm font-medium leading-snug text-foreground">
            {bundle.paidPairs
              ? t("buyGetPairs", { buy: bundle.paidPairs, get: bundle.pairs - bundle.paidPairs })
              : t("bundleGift", { count: bundle.pairs, gift: bundle.giftName ?? "" })}
          </h3>
        )}
        {bundle.paidPairs && bundle.giftName && <p className="m-0 text-xs text-muted-foreground">{t("extraGift", { gift: bundle.giftName })}</p>}
        <button
          type="button"
          aria-pressed={bundle.selected}
          onClick={bundle.select}
          className="min-h-9 rounded-sm text-xs font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
        >
          {t("chooseBundle", { count: bundle.pairs })}
        </button>
      </div>
    </section>
  );

  return (
    <section aria-labelledby={heading} className="grid gap-1 border-t border-border pt-1">
      <h2 id={heading} className="sr-only">{benefits("heading")}</h2>
      {cue && <p className="m-0 text-xs leading-relaxed text-muted-foreground">{cue}</p>}
      <div className="divide-y divide-border" data-pdp-checkout-benefits>
        {couponRows}
        {bundleRow}
      </div>
      {copyStatus && !copyStatus.copied && (
        <p lang="vi" className="m-0 px-3 py-2 text-xs text-muted-foreground" role="status">{t("copyFailed")}</p>
      )}
      <p lang="vi" role="status" className="sr-only">
        {copyStatus?.copied && t("copiedCode", { code: copyStatus.code })}
      </p>
    </section>
  );
}
