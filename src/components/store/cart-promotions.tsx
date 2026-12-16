"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy, Lightbulb, Ticket, Truck } from "lucide-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
import { GRAB_CARRIER } from "@/lib/shipping/carrier-availability";
import { formatPrice } from "@/lib/utils";
import type { CartVoucher } from "@/lib/voucher/cart-vouchers";
import { getBogoReward, isBogoBenefit } from "@/lib/voucher/bogo";
import type { VoucherBenefit } from "@/lib/voucher/calculator";
import { getAutomaticPaymentBenefit, getAutomaticPaymentDiscount } from "@/lib/voucher/payment-discount";
import { isAutomaticShippingBenefit } from "@/lib/voucher/shipping-discount";

type ManualBenefit = Extract<VoucherBenefit, { scope: "cart" | "shipping" }>;
type ManualVoucher = CartVoucher & { benefit: ManualBenefit };

const minimum = (voucher: CartVoucher) => voucher.minimumCartSubtotal ?? 0;
const panelClassName = "mt-4 divide-y divide-primary/15 rounded-[1.125rem] border border-primary/20 bg-[var(--pdp-blush)] px-3.5";

export function CartPromotions({ query, bogoDiscount, subtotal, currency, onContinueShopping }: {
  query: UseQueryResult<CartVoucher[]>;
  bogoDiscount: number;
  subtotal: number;
  currency: string;
  onContinueShopping: () => void;
}) {
  const locale = useLocale();
  const format = useFormatter();
  const t = useTranslations("ProductOffer.cartPromotions");
  const benefits = useTranslations("ProductOffer.purchaseBenefits");
  const deals = useTranslations("Promotions");
  const [copyResult, setCopyResult] = useState<{ code: string; copied: boolean }>();
  const money = (value: number) => formatPrice(value, locale, currency);

  if (query.isPending) {
    return (
      <div role="status" className={panelClassName}>
        <span className="sr-only">{benefits("loadingOffers")}</span>
        <div aria-hidden="true" className="flex items-center gap-3 py-3.5">
          <Skeleton className="size-[1.125rem] shrink-0 bg-primary/10 motion-reduce:animate-none" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3 bg-primary/10 motion-reduce:animate-none" />
            <Skeleton className="h-3 w-full bg-primary/10 motion-reduce:animate-none" />
          </div>
          <Skeleton className="size-11 shrink-0 rounded-xl bg-primary/10 motion-reduce:animate-none" />
        </div>
        <div aria-hidden="true" className="flex items-start gap-3 py-3.5">
          <Skeleton className="size-[1.125rem] shrink-0 bg-primary/10 motion-reduce:animate-none" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-4/5 bg-primary/10 motion-reduce:animate-none" />
            <Skeleton className="h-3 w-2/3 bg-primary/10 motion-reduce:animate-none" />
          </div>
        </div>
      </div>
    );
  }

  if (query.isError) {
    return (
      <p role="status" className="mt-4 text-sm text-muted-foreground">
        {benefits("offersUnavailable")}{" "}
        <button type="button" onClick={() => void query.refetch()} className="min-h-11 min-w-11 font-medium text-primary underline underline-offset-2">
          {benefits("retry")}
        </button>
      </p>
    );
  }

  const now = Date.now();
  const active = query.data.filter(({ endsAt }) => Date.parse(endsAt) > now);
  const vouchers = active.filter((voucher): voucher is ManualVoucher =>
    (voucher.benefit?.scope === "cart" || voucher.benefit?.scope === "shipping")
    && (voucher.benefit.type === "free_shipping" || voucher.benefit.value > 0)
  );
  const eligible = vouchers.filter((voucher) => subtotal >= minimum(voucher));
  const unlocked = eligible.find(({ benefit }) => benefit.type === "free_shipping") ?? eligible[0];
  const upcoming = vouchers
    .filter((voucher) => minimum(voucher) > subtotal
      && !(unlocked?.benefit.type === "free_shipping" && voucher.benefit.scope === "shipping"))
    .map((voucher) => ({ threshold: minimum(voucher), label: benefitLabel(voucher.benefit) }));

  const vietQr = getAutomaticPaymentDiscount(active, { method: "online", subtotal, remainingSubtotal: subtotal - bogoDiscount });
  const cod = getAutomaticPaymentDiscount(active, { method: "cod", subtotal, remainingSubtotal: subtotal - bogoDiscount });
  const paymentOffers = [
    vietQr > 0 && paymentLabel("online", vietQr),
    cod > 0 && paymentLabel("cod", cod),
  ].filter((offer) => typeof offer === "string");

  for (const voucher of active) {
    const threshold = minimum(voucher);
    if (threshold <= subtotal) continue;
    const benefit = getAutomaticPaymentBenefit(voucher.benefit);
    if (!benefit) continue;
    const method = benefit.paymentMethod === "cod" ? "cod" : "online";
    const discount = getAutomaticPaymentDiscount(active, { method, subtotal: threshold });
    if (discount > (method === "cod" ? cod : vietQr)) {
      upcoming.push({ threshold, label: paymentLabel(method, discount) });
    }
  }

  const next = upcoming.sort((first, second) => first.threshold - second.threshold)[0];
  const bogo = bogoDiscount === 0 ? active.find(offer => isBogoBenefit(offer.benefit) && offer.eligibleVariantIds?.length) : undefined;
  const reward = getBogoReward(bogo?.benefit);
  if (!next && !unlocked && paymentOffers.length === 0 && !bogo) return null;

  function paymentLabel(method: "online" | "cod", amount: number) {
    const benefit = benefits("savings", { value: money(amount) });
    return method === "cod"
      ? benefits("paymentSavingsCod", { benefit })
      : benefits("paymentSavings", { benefit, method: benefits("vietQr") });
  }

  function benefitLabel(benefit: ManualBenefit) {
    if (benefit.type === "free_shipping") return benefits("freeShipping");
    if (benefit.scope === "shipping" && benefit.type === "flat_rate") {
      return benefit.carrier?.trim().toLowerCase() === GRAB_CARRIER
        ? benefits("grabFlatShipping", { value: money(benefit.value) })
        : benefits("flatShipping", { value: money(benefit.value) });
    }
    if (benefit.scope === "shipping") return benefits("shippingSavings", { value: money(benefit.value) });
    if (benefit.type === "fixed_amount") return benefits("savings", { value: money(benefit.value) });
    const percent = format.number(benefit.value / 100, { style: "percent", maximumFractionDigits: 2 });
    const savings = benefits("savings", { value: percent });
    return benefit.maxDiscountAmount
      ? `${savings} · ${benefits("discountCap", { value: money(benefit.maxDiscountAmount) })}`
      : savings;
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopyResult({ code, copied: true });
    } catch {
      setCopyResult({ code, copied: false });
    }
  }

  const copied = copyResult?.code === unlocked?.code ? copyResult?.copied : undefined;
  const unlockedIsAutomatic = Boolean(unlocked && isAutomaticShippingBenefit(unlocked.benefit));
  const UnlockedIcon = unlocked?.benefit.scope === "shipping" ? Truck : Ticket;

  return (
    <section aria-label={t("title")} className={panelClassName} data-cart-promotions>
      {bogo && (
        <div className="py-3">
          <p className="text-base leading-snug font-semibold text-primary">
            {reward ? reward.percentage === 100 ? deals("chooseGift") : deals("chooseDiscountedReward", { percent: reward.percentage }) : deals("bogo")}
          </p>
          <p className="mt-1 text-sm leading-snug text-muted-foreground">{deals(reward ? "rewardPerItem" : "bogoRule")}</p>
          {minimum(bogo) > subtotal && (
            <p className="mt-1 text-sm leading-snug text-muted-foreground">{deals("minimum", { amount: money(minimum(bogo)) })}</p>
          )}
          <Link href={`/${locale}/promotions?offer=${encodeURIComponent(bogo.id)}`} onNavigate={onContinueShopping} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-2">
            {deals("eligibleProducts")}
          </Link>
        </div>
      )}
      {next && (
        <div className="py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <div aria-live="polite">
              <p className="text-base leading-snug font-semibold">{next.label}</p>
              <p className="mt-1 text-sm leading-snug text-muted-foreground">{t("spendMore", { amount: money(next.threshold - subtotal) })}</p>
            </div>
            <Link href={`/${locale}/collections/all`} onNavigate={onContinueShopping}
              className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
              {t("shopMore")} <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          <progress value={subtotal} max={next.threshold} aria-label={next.label}
            className="mt-2 block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-primary/15 [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-primary/15 [&::-webkit-progress-value]:bg-primary" />
        </div>
      )}
      {unlocked && (
        <div className="flex items-start gap-2.5 py-3.5">
          <UnlockedIcon className="mt-0.5 size-[1.125rem] shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p aria-live="polite" className="text-base leading-snug font-semibold min-[400px]:text-[1.0625rem]">{benefitLabel(unlocked.benefit)}</p>
            <p className="mt-1.5 text-sm leading-snug text-muted-foreground">
              {unlockedIsAutomatic
                ? t("automaticShippingAtCheckout")
                : t.rich("useCode", { code: unlocked.code, voucher: (value) => <code className="select-all font-semibold wrap-anywhere text-foreground">{value}</code> })}
            </p>
            {!unlockedIsAutomatic && copied === false && <p role="status" className="mt-1 text-xs text-muted-foreground">{benefits("copyFailed")}</p>}
            {!unlockedIsAutomatic && copied && <span role="status" className="sr-only">{benefits("codeCopied", { code: unlocked.code })}</span>}
          </div>
          {!unlockedIsAutomatic && (
            <button type="button" onClick={() => void copyCode(unlocked.code)}
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-primary/30 bg-background text-primary hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
              aria-label={copied ? benefits("copied") : `${benefits("copyCode")} ${unlocked.code}`}
              title={copied ? benefits("copied") : benefits("copyCode")}>
              {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            </button>
          )}
        </div>
      )}
      {paymentOffers.length > 0 && (
        <div className="flex items-start gap-2.5 py-3.5">
          <Lightbulb className="mt-0.5 size-[1.125rem] shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            {paymentOffers.map((offer) => (
              <p key={offer} className="text-base leading-snug font-semibold min-[400px]:text-[1.0625rem]">{offer}</p>
            ))}
            <p className="mt-1.5 text-sm leading-snug text-muted-foreground">{t("automaticAtCheckout")}</p>
          </div>
        </div>
      )}
    </section>
  );
}
