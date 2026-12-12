"use client";

import { useId, useState } from "react";
import { ChevronDown, Gift } from "lucide-react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { useStorefrontHydration } from "@/components/storefront/product-urgency";
import { cn, formatPrice } from "@/lib/utils";
import { getBogoDiscount, getRewardUnitDiscount } from "@/lib/voucher/bogo";
import { useCartStore } from "@/stores/cart-store";
import { PromotionItemsButton, type PromotionItem } from "./promotion-items-button";
import { usePromotionChoices, type ProductRewardOffer } from "./product-purchase-benefits";

export function ProductRewardPicker({ offer, trigger, currency }: {
  offer: ProductRewardOffer;
  trigger: PromotionItem;
  currency: string;
}) {
  const t = useTranslations("Promotions");
  const locale = useLocale();
  const groupId = useId();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<string>();
  const hydrated = useStorefrontHydration();
  const currentCart = useCartStore(state => state.items);
  const cart = hydrated ? currentCart : [];
  const percentage = offer.benefit.value;
  const gift = percentage === 100;
  const title = gift ? t("chooseGift") : t("chooseDiscountedReward", { percent: percentage });
  const price = (value: number) => formatPrice(value, locale, currency);

  const choices = usePromotionChoices(offer.id, trigger.variantId, open);
  const options = choices.isError ? [] : choices.data?.options ?? [];
  const selected = options.find(option => option.variantId === choice) ?? options[0];
  const groups = new Map<string, PromotionItem[]>();
  for (const option of options) {
    const group = groups.get(option.productSlug);
    if (group) group.push(option);
    else groups.set(option.productSlug, [option]);
  }

  const eligibleOffer = {
    ...offer,
    minimumCartSubtotal: offer.minimumCartSubtotal ?? null,
    eligibleVariantIds: offer.benefit.variantIds,
    eligibleRewardVariantIds: offer.benefit.rewardVariantIds,
  };
  const cartSubtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const currentSavings = selected ? getBogoDiscount([eligibleOffer], cart, cartSubtotal) : 0;
  const rewardSavings = selected ? getRewardUnitDiscount(selected.price, percentage) : 0;
  const discountWithReward = selected ? getBogoDiscount(
    [eligibleOffer], [...cart, selected], cartSubtotal + selected.price,
  ) : 0;
  const rewardOnly = rewardSavings > 0 && discountWithReward - currentSavings >= rewardSavings;
  const added = selected ? (rewardOnly ? [selected] : [trigger, selected]) : [];
  const addedSubtotal = added.reduce((sum, item) => sum + item.price, 0);
  const minimum = offer.minimumCartSubtotal ?? 0;
  const needsMinimum = cartSubtotal + addedSubtotal < minimum;

  return (
    <details className="group rounded-sm border border-primary/20 bg-background/75" data-pdp-rewards
      onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/8 text-primary">
          <Gift className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <strong className="block text-sm font-semibold text-primary">{title}</strong>
          <span className="block text-xs text-muted-foreground">{t("rewardPerItem")}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-primary transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      {open && (
        <div className="space-y-3 border-t border-primary/12 p-3">
          {choices.isPending && (
            <p role="status" className="h-16 animate-pulse bg-muted p-3 text-xs text-muted-foreground motion-reduce:animate-none">
              {t("checkingPair")}
            </p>
          )}
          {choices.isError && (
            <p role="status" className="text-xs text-muted-foreground">
              {t("pairCheckFailed")}{" "}
              <button type="button" onClick={() => void choices.refetch()} className="font-semibold text-primary underline">{t("rewardRetry")}</button>
            </p>
          )}
          {choices.isSuccess && !options.length && <p role="status" className="text-xs text-muted-foreground">{t("rewardNone")}</p>}
          {selected && (
            <>
              <fieldset className="m-0 grid gap-2 border-0 p-0">
                <legend className="sr-only">{title}</legend>
                {[...groups].map(([slug, variants]) => {
                  const active = selected.productSlug === slug;
                  const option = active ? selected : variants[0];
                  const amount = option.price - getRewardUnitDiscount(option.price, percentage);
                  return (
                    <div key={slug} className={cn("rounded-sm border bg-background", active ? "border-primary" : "border-border")}>
                      <label className="flex cursor-pointer items-center gap-2.5 p-2.5">
                        <input type="radio" name={groupId} checked={active} onChange={() => setChoice(option.variantId)} className="shrink-0 accent-primary" />
                        <span className="relative size-12 shrink-0 overflow-hidden rounded-sm bg-muted">
                          {option.image && <Image src={option.image} alt="" fill sizes="48px" className="object-cover" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">{option.productName}</span>
                          <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs">
                            <strong className="font-semibold text-primary">{price(amount)}</strong>
                            <del className="text-muted-foreground">{price(option.price)}</del>
                          </span>
                        </span>
                      </label>
                      {active && variants.length > 1 ? (
                        <select aria-label={t("rewardVariant", { product: option.productName })}
                          value={selected.variantId} onChange={event => setChoice(event.target.value)}
                          className="mx-2.5 mb-2.5 min-h-9 max-w-[calc(100%-1.25rem)] rounded-sm border border-border bg-background px-2 text-xs">
                          {variants.map(variant => <option key={variant.variantId} value={variant.variantId}>{variant.variantName}</option>)}
                        </select>
                      ) : option.variantName && (
                        <p className="mx-2.5 mb-2.5 pl-[4.5rem] text-xs text-muted-foreground">{option.variantName}</p>
                      )}
                    </div>
                  );
                })}
              </fieldset>
              {minimum > 0 && <p className="text-xs text-muted-foreground">{t("minimum", { amount: price(minimum) })}</p>}
              <PromotionItemsButton key={selected.variantId} items={added} total={addedSubtotal - rewardSavings}
                code={offer.code} disabled={needsMinimum || rewardSavings === 0}
                label={t(rewardOnly ? "addRewardOnly" : "addRewardPair", { price: price(addedSubtotal - rewardSavings) })} />
            </>
          )}
        </div>
      )}
    </details>
  );
}
