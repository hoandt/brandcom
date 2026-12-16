"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Check, CheckCircle2 } from "lucide-react";
import { cn, formatPrice } from "@/lib/utils";
import type { PromotionSettings } from "@/lib/product-promotion";
import {
  compareSizes,
  extractConsistentVariantAxes,
  getColorSwatch,
  parseVariantAttributes,
} from "@/lib/variant-attributes";

export { parseVariantAttributes };

export type CroVariant = {
  id: string;
  name: string;
  price: number;
  comparePrice?: number | null;
  stock: number;
};

export type OfferVariant = CroVariant & {
  color: string | null;
  size: string | null;
  pairCount: number | null;
  perPair: number | null;
  referencePrice: number | null;
  savings: number;
};

export function OfferPrice({ offer, locale, currency }: {
  offer: OfferVariant;
  locale: string;
  currency?: string;
}) {
  const t = useTranslations("ProductOffer");
  const { price, pairCount, referencePrice, savings } = offer;
  const percent = referencePrice ? Math.round(savings / referencePrice * 100) : 0;
  return (
    <span className="flex flex-wrap items-baseline gap-x-2.5 text-foreground">
      <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
        <span className="text-[clamp(1.625rem,4vw,2rem)] font-semibold leading-none tracking-tight tabular-nums">{formatPrice(price, locale, currency)}</span>
        {pairCount !== null && <span className="text-xs font-medium text-muted-foreground">/ {t("bundleQuantity", { count: pairCount })}</span>}
      </span>
      {referencePrice !== null && (
        <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums">
          <s className="whitespace-nowrap text-sm text-muted-foreground">{formatPrice(referencePrice, locale, currency)}</s>
          {percent > 0 && <span className="rounded-full bg-[#f1f0f0] px-2 py-0.5 leading-4 font-semibold text-primary">−{percent}%</span>}
        </span>
      )}
    </span>
  );
}

export function getVariantOffers<T extends CroVariant>(variants: T[]) {
  const { parsed, isConsistent: hasConsistentAxes } = extractConsistentVariantAxes(variants);

  const isPairBundle = hasConsistentAxes && parsed[0].pairCount !== null;
  const singles = new Map<string, number>();
  if (isPairBundle) {
    parsed.forEach(({ color, size, pairCount }, index) => {
      if (pairCount === 1) singles.set(`${color ?? ""}:${size ?? ""}`, variants[index].price);
    });
  }

  const offers = variants.map((variant, index): T & OfferVariant => {
    const { color, size, pairCount } = hasConsistentAxes
      ? parsed[index]
      : { color: null, size: null, pairCount: null };
    const comparePrice = variant.comparePrice && variant.comparePrice > variant.price ? variant.comparePrice : null;
    const singlesPrice = pairCount && pairCount > 1 ? (singles.get(`${color ?? ""}:${size ?? ""}`) ?? 0) * pairCount : 0;
    const referencePrice = singlesPrice > variant.price ? singlesPrice : comparePrice;
    return {
      ...variant,
      color,
      size,
      pairCount,
      perPair: pairCount ? variant.price / pairCount : null,
      referencePrice,
      savings: referencePrice === null ? 0 : referencePrice - variant.price,
    };
  });
  return isPairBundle
    ? offers.sort((a, b) => (a.pairCount ?? 0) - (b.pairCount ?? 0) || compareSizes(a.size ?? "", b.size ?? ""))
    : offers;
}

export function getUpgradeOffer<T extends OfferVariant>(offers: T[], selected: OfferVariant, cartQuantity: (id: string) => number) {
  const { pairCount, perPair } = selected;
  if (pairCount === null || perPair === null) return undefined;
  return offers.find((offer) =>
    offer.color === selected.color && offer.size === selected.size && offer.price > selected.price && offer.pairCount !== null && offer.pairCount > pairCount &&
    offer.perPair !== null && offer.perPair < perPair &&
    offer.stock > cartQuantity(offer.id),
  );
}

export function getOverviewBundle(
  offers: OfferVariant[],
  selected: OfferVariant,
  cartQuantity: (id: string) => number,
  buyXGetY: PromotionSettings["buyXGetY"],
  threePairGift?: string,
) {
  const sameOption = offers.filter((offer) => offer.color === selected.color && offer.size === selected.size && offer.pairCount !== null);
  const available = sameOption.filter((offer) => offer.stock > cartQuantity(offer.id) || (offer.id === selected.id && offer.stock > 0));
  let freePairsBundle: OfferVariant | undefined;
  if (buyXGetY) {
    const paid = sameOption.find((offer) => offer.pairCount === buyXGetY.buyPairs);
    if (paid) {
      freePairsBundle = available.find((offer) =>
        offer.pairCount === buyXGetY.buyPairs + buyXGetY.giftPairs && offer.price === paid.price
      );
    }
  }

  const includedGiftBundle = threePairGift ? available.find((offer) => offer.pairCount === 3) : undefined;
  const bundle = freePairsBundle ?? includedGiftBundle;
  if (!bundle?.pairCount) return;

  const pairs = bundle.pairCount;
  const giftName = pairs === 3 ? threePairGift : undefined;
  const paidPairs = freePairsBundle ? buyXGetY?.buyPairs : undefined;

  return { id: bundle.id, pairs, paidPairs, giftName, selected: bundle.id === selected.id };
}

export function BundleSelector({
  variants,
  selectedVariantId,
  onSelect,
  locale,
  currency,
  bestVariantId,
  suggestedVariantId,
  perks = {},
  shippingMinimum,
}: {
  variants: OfferVariant[];
  selectedVariantId: string;
  onSelect: (variantId: string) => void;
  locale: string;
  currency?: string;
  bestVariantId?: string;
  suggestedVariantId?: string;
  perks?: Record<string, string>;
  shippingMinimum?: number;
}) {
  const groupName = useId();
  const t = useTranslations("ProductOffer");
  const selected = variants.find((variant) => variant.id === selectedVariantId) ?? variants[0];
  const isBundle = variants.some((variant) => variant.pairCount !== null);
  const colors = [...new Set(variants.map((variant) => variant.color).filter((color): color is string => color !== null))];
  const sizes = [...new Set(variants.map((variant) => variant.size).filter((size): size is string => size !== null))].sort(compareSizes);
  const hasStructuredAxes = isBundle || colors.length > 0 || sizes.length > 0;

  const pickByColor = (color: string) => {
    const inColor = variants.filter((variant) => variant.color === color && variant.stock > 0);
    return (
      inColor.find((variant) => variant.size === selected?.size && variant.pairCount === selected?.pairCount)
      ?? inColor.find((variant) => variant.size === selected?.size)
      ?? inColor.find((variant) => variant.pairCount === selected?.pairCount)
      ?? inColor[0]
    );
  };

  const pickBySize = (size: string) => {
    const inSize = variants.filter((variant) => variant.size === size && variant.stock > 0);
    return (
      inSize.find((variant) => variant.color === selected?.color && variant.pairCount === selected?.pairCount)
      ?? inSize.find((variant) => variant.color === selected?.color)
      ?? inSize.find((variant) => variant.pairCount === selected?.pairCount)
      ?? inSize[0]
    );
  };

  if (hasStructuredAxes) {
    const bundleVariants = isBundle
      ? variants.filter((variant): variant is OfferVariant & { pairCount: number } =>
        variant.pairCount !== null
        && variant.color === (selected?.color ?? null)
        && variant.size === (selected?.size ?? null))
      : [];
    const availableBundles = bundleVariants.filter(({ stock }) => stock > 0);
    const hasBundleBadges = availableBundles.some(({ id }) => id === bestVariantId || id === suggestedVariantId);
    const qualifiesForFreeShipping = ({ price }: OfferVariant) => shippingMinimum !== undefined && price >= shippingMinimum;
    const showShippingOnCards = availableBundles.some(qualifiesForFreeShipping);
    const hasColors = colors.length > 0;
    const hasSizes = sizes.length > 0;
    const showSideBySide = hasColors && hasSizes && colors.length <= 3 && sizes.length <= 3;

    return (
      <div className="grid gap-3.5">
        {(hasColors || hasSizes) && (
          <div
            className={cn(
              "rounded-2xl border border-black/[0.07] bg-white p-3 shadow-[0_1px_4px_rgba(0,0,0,0.04)] sm:p-3.5",
              showSideBySide ? "grid grid-cols-2 items-start gap-3 sm:gap-4" : "grid gap-3",
            )}
          >
            {hasColors && (
              <fieldset className="min-w-0">
                <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#5f5a5c]">
                  {t("colorChoice")}
                  {selected?.color && <span className="font-semibold normal-case tracking-normal text-foreground"> · {selected.color}</span>}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {colors.map((color) => {
                    const next = pickByColor(color);
                    const isSelected = selected?.color === color;
                    const swatch = getColorSwatch(color);
                    return (
                      <button
                        key={color}
                        type="button"
                        aria-pressed={isSelected}
                        disabled={!next}
                        onClick={() => next && onSelect(next.id)}
                        className={cn(
                          "inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[13px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                          isSelected
                            ? "border-primary bg-[#fdf6f8] font-semibold text-primary ring-1 ring-inset ring-primary"
                            : "border-black/[0.09] bg-white font-medium text-[#4a4547] hover:border-primary/45",
                          !next && "cursor-not-allowed opacity-40 line-through",
                        )}
                      >
                        {swatch && (
                          <span
                            aria-hidden="true"
                            className="size-3.5 shrink-0 rounded-full border border-foreground/20"
                            style={{ backgroundColor: swatch }}
                          />
                        )}
                        <span>{color}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            {hasSizes && (
              <fieldset
                className={cn(
                  "min-w-0",
                  showSideBySide
                    ? "border-l border-black/[0.07] pl-3 sm:pl-4"
                    : hasColors && "border-t border-black/[0.07] pt-3",
                )}
              >
                <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#5f5a5c]">
                  {t("sizeChoice")}
                  {selected?.size && <span className="font-semibold normal-case tracking-normal text-foreground"> · {selected.size}</span>}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {sizes.map((size) => {
                    const next = pickBySize(size);
                    const isSelected = selected?.size === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        aria-pressed={isSelected}
                        disabled={!next}
                        onClick={() => next && onSelect(next.id)}
                        className={cn(
                          "inline-flex min-h-9 min-w-11 items-center justify-center rounded-xl border px-3 py-1.5 text-[13px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                          isSelected
                            ? "border-primary bg-[#fdf6f8] font-semibold text-primary ring-1 ring-inset ring-primary"
                            : "border-black/[0.09] bg-white font-medium text-[#4a4547] hover:border-primary/45",
                          !next && "cursor-not-allowed opacity-40 line-through",
                        )}
                      >
                        {size}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}
          </div>
        )}

        {isBundle && bundleVariants.length > 0 && (
          <fieldset role="radiogroup" aria-labelledby={`${groupName}-label`} className="min-w-0">
            <legend
              id={`${groupName}-label`}
              className="mb-2.5 text-xs font-semibold uppercase tracking-[0.04em] text-[#4a4547]"
            >
              {t("bundleChoice")}
            </legend>
            <div className={cn("grid items-stretch gap-2 lg:gap-x-3", bundleVariants.length === 1 ? "grid-cols-1" : bundleVariants.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
              {bundleVariants.map((variant) => {
                const count = variant.pairCount;
                const isSelected = selectedVariantId === variant.id;
                const isOutOfStock = variant.stock <= 0;
                const isBestValue = variant.id === bestVariantId;
                const badge = isBestValue ? t("bestValue") : variant.id === suggestedVariantId ? t("recommended") : null;
                const pricePerPair = variant.perPair ?? variant.price;
                const compactUnitPrice = Math.round(pricePerPair / 100) / 10;
                const unitPrice = locale === "vi" && currency === "VND" && pricePerPair >= 1000
                  ? `${compactUnitPrice * 1000 === Math.round(pricePerPair) ? "" : "≈"}${compactUnitPrice.toLocaleString(locale)}k`
                  : formatPrice(pricePerPair, locale, currency);
                const showFreeShipping = showShippingOnCards && qualifiesForFreeShipping(variant);
                const perk = perks[variant.id];

                return (
                  <label key={variant.id} className={cn("relative block min-w-0", isSelected && "z-10")}>
                    <input type="radio" name={groupName} value={variant.id} checked={isSelected} disabled={isOutOfStock}
                      onChange={() => onSelect(variant.id)} className="peer sr-only" />
                    <span className={cn(
                      "relative flex h-full min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border px-1.5 py-2.5 text-center transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-disabled:cursor-not-allowed peer-disabled:opacity-45 sm:px-3 sm:py-3",
                      isSelected
                        ? "border-primary bg-[#fdf6f8] ring-1 ring-inset ring-primary shadow-[0_2px_6px_rgba(0,0,0,0.05)]"
                        : "border-black/[0.07] bg-white shadow-[0_1px_4px_rgba(0,0,0,0.04)] hover:border-primary/40",
                    )}>
                      {isSelected && !isOutOfStock && (
                        <span
                          aria-hidden="true"
                          className="absolute top-2 right-2 grid size-3.5 place-items-center rounded-full bg-primary text-primary-foreground sm:size-4"
                        >
                          <Check className="size-2.5" strokeWidth={3} />
                        </span>
                      )}
                      {hasBundleBadges && (
                        <span className={cn("flex min-h-4 w-full shrink-0 items-center justify-center", isSelected && "pr-3")}>
                          {!isOutOfStock && badge && (
                            <span
                              className={cn(
                                "max-w-full rounded-full px-1.5 py-0.5 text-[10px] leading-tight font-semibold sm:px-2",
                                isBestValue ? "bg-primary text-primary-foreground" : "bg-[#f1f0f0] text-[#555555]",
                              )}
                              title={badge}
                            >
                              {badge}
                            </span>
                          )}
                        </span>
                      )}
                      <span className="text-sm leading-tight font-medium text-foreground">
                        {t("bundleQuantity", { count })}
                      </span>
                      <span className={cn(
                        "max-w-full text-[clamp(0.875rem,3.8vw,1.125rem)] leading-tight font-bold tracking-tight tabular-nums",
                        isSelected ? "text-primary" : "text-foreground",
                      )}>
                        {formatPrice(variant.price, locale, currency)}
                      </span>
                      <span className="min-h-3.5 text-[11px] leading-tight text-muted-foreground tabular-nums">
                        {count > 1 ? t("pricePerPair", { price: unitPrice }) : null}
                      </span>
                      {!isOutOfStock && showShippingOnCards && !showFreeShipping && (
                        <span className="sr-only">{t("shippingIneligibleShort")}</span>
                      )}
                      {(isOutOfStock || showFreeShipping || perk) && (
                        <span className="mt-auto grid w-full gap-0.5 pt-1 text-[11px] leading-tight text-muted-foreground sm:flex sm:flex-wrap sm:justify-center sm:gap-x-2">
                          {isOutOfStock ? (
                            <span className="text-muted-foreground">{t("outOfStock")}</span>
                          ) : (
                            <>
                              {showFreeShipping && (
                                <span className={cn(
                                  "inline-flex items-center justify-center gap-1 whitespace-nowrap",
                                  isSelected ? "font-medium text-primary/90" : "text-muted-foreground",
                                )}>
                                  <Check className={cn("size-3 shrink-0", isSelected ? "text-primary" : "text-muted-foreground")} strokeWidth={1.8} aria-hidden="true" />
                                  <span aria-hidden="true">{t("freeShippingShort")}</span>
                                  <span className="sr-only">{t("shippingEligibleShort")}</span>
                                </span>
                              )}
                              {perk && <span className="text-muted-foreground">{perk}</span>}
                            </>
                          )}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
      </div>
    );
  }

  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[0.04em] text-[#4a4547]">
        {t("variantChoice")}
      </legend>
      <div className="flex flex-wrap gap-2">
        {variants.map((variant) => {
          const isSelected = selectedVariantId === variant.id;
          const isOutOfStock = variant.stock <= 0;
          return (
            <button
              key={variant.id}
              type="button"
              disabled={isOutOfStock}
              onClick={() => onSelect(variant.id)}
              aria-label={`${variant.name}${isOutOfStock ? ` · ${t("outOfStock")}` : ""}`}
              aria-pressed={isSelected}
              className={cn(
                "flex min-h-10 min-w-11 items-center justify-center rounded-xl border px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                isSelected
                  ? "border-primary bg-white font-semibold text-primary ring-1 ring-inset ring-primary shadow-[0_3px_10px_-3px_rgba(102,29,49,0.22)]"
                  : "border-border/75 bg-white/65 font-medium text-foreground/75 hover:border-primary/45 hover:bg-white",
                isOutOfStock && "cursor-not-allowed opacity-40",
              )}
            >
              <span className={cn("break-words", isOutOfStock && "line-through")}>{variant.name}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function ProductComparisonSection({ comparison }: { comparison: NonNullable<PromotionSettings["comparison"]> }) {
  const t = useTranslations("ProductOffer");
  return (
    <section className="w-full overflow-hidden bg-[var(--pdp-stone)] px-4 py-14 sm:px-6 lg:px-8 lg:py-20" aria-labelledby="comparison-heading">
      <div className="mx-auto max-w-5xl">
        <div className="mx-auto mb-9 max-w-2xl text-center">
          <h2 id="comparison-heading" className="m-0 font-heading text-3xl font-medium leading-tight text-[var(--pdp-ink)] sm:text-4xl">
            {comparison.title}
          </h2>
        </div>

        <div className="overflow-hidden rounded-[4px] border border-[var(--pdp-line)] bg-[var(--pdp-paper)]">
          <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.15fr)_minmax(0,1fr)] bg-[var(--pdp-stone)] text-xs font-medium text-[var(--pdp-ink)] sm:text-sm">
            <div className="px-3 py-3 sm:px-5">{t("comparisonCriteria")}</div>
            <div className="px-3 py-3 sm:px-5">Auria</div>
            <div className="px-3 py-3 sm:px-5">{t("comparisonAlternative")}</div>
          </div>
          {comparison.rows.map(({ label, auria, alternative }, index) => (
            <div key={index} className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.15fr)_minmax(0,1fr)] break-words border-t border-[var(--pdp-line)] text-xs leading-4 sm:text-sm sm:leading-5">
              <div className="flex items-center px-3 py-4 font-medium text-[var(--pdp-ink)] sm:px-5">{label}</div>
              <div className="flex items-start gap-2 px-3 py-4 text-[var(--pdp-ink)] sm:px-5">
                <CheckCircle2 className="mt-0.5 hidden size-4 shrink-0 text-[var(--pdp-muted)] sm:block" aria-hidden="true" />
                <span>{auria}</span>
              </div>
              <div className="px-3 py-4 text-[var(--pdp-muted)] sm:px-5">{alternative}</div>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
}
