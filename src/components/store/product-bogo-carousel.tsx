"use client";

import { Fragment, useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Gift, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { formatPrice, formatStorefrontProductName } from "@/lib/utils";
import { getBogoDiscount } from "@/lib/voucher/bogo";
import { useCartStore } from "@/stores/cart-store";
import { usePromotionChoices } from "./product-purchase-benefits";
import type { PromotionItem } from "./promotion-items-button";
import { ProductQuickView } from "./product-quick-view";

export function ProductBogoCarousel({ offerId, code, endsAt, trigger, triggerStock, minimum, currency }: {
  offerId: string;
  code: string;
  endsAt: string;
  trigger: PromotionItem;
  triggerStock: number;
  minimum?: number | null;
  currency: string;
}) {
  const locale = useLocale();
  const t = useTranslations("Promotions");
  const quick = useTranslations("CartDiscovery");
  const choices = usePromotionChoices(offerId, trigger.variantId);
  const options = choices.data?.options ?? [];
  const cart = useCartStore(state => state.items);
  const [selection, setSelection] = useState<{ choiceId: string; previewId: string }>();
  const launcher = useRef<HTMLButtonElement | null>(null);
  const trackId = useId();
  const track = useRef<HTMLUListElement>(null);
  const [nav, setNav] = useState({ previous: false, next: false });
  const offerHref = `/${locale}/promotions?offer=${encodeURIComponent(offerId)}`;
  const price = (value: number) => formatPrice(value, locale, currency);
  const ordered = options.filter(item => item.variantId !== trigger.variantId || triggerStock >= 2)
    .sort((first, second) => Number(first.variantId === trigger.variantId) - Number(second.variantId === trigger.variantId));

  useEffect(() => {
    const list = track.current;
    if (!list) return;

    const update = () => {
      const previous = list.scrollLeft > 1;
      const next = list.scrollWidth - list.clientWidth - list.scrollLeft > 1;
      setNav(current => current.previous === previous && current.next === next ? current : { previous, next });
    };

    const observer = new ResizeObserver(update);
    observer.observe(list);
    list.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", update);
    };
  }, [ordered.length, choices.isSuccess]);

  function move(direction: -1 | 1) {
    const list = track.current;
    if (!list) return;
    const step = list.firstElementChild?.getBoundingClientRect().width ?? 0;
    list.scrollBy({
      left: direction * (step + (parseFloat(getComputedStyle(list).columnGap) || 0)),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  if (choices.isSuccess && !ordered.length) return null;

  const selected = ordered.find(item => item.variantId === selection?.choiceId);
  const preview = selection?.previewId === selected?.variantId ? selected : trigger;
  const closeQuickView = () => setSelection(undefined);
  const offer = {
    benefit: { scope: "bogo", type: "cheapest_free" },
    endsAt,
    minimumCartSubtotal: minimum ?? null,
    eligibleVariantIds: options.map(item => item.variantId),
  };

  function openPair(choiceId: string, previewId: string, element: HTMLButtonElement) {
    launcher.current = element;
    setSelection({ choiceId, previewId });
  }

  let purchase;
  if (selected) {
    const currentSubtotal = cart.reduce((total, item) => total + item.price * item.quantity, 0);
    const currentDiscount = getBogoDiscount([offer], cart, currentSubtotal);
    const savingsFor = (items: PromotionItem[], subtotal: number) =>
      getBogoDiscount([offer], [...cart, ...items], currentSubtotal + subtotal) - currentDiscount;
    const pair = selected.variantId === trigger.variantId
      ? [{ ...selected, quantity: 2 }]
      : [trigger, selected];
    const hasTrigger = cart.some(item => item.variantId === trigger.variantId);
    const hasCompanion = cart.some(item => item.variantId === selected.variantId);
    const addOn = hasTrigger ? selected : hasCompanion ? trigger : undefined;
    const items = addOn && savingsFor([addOn], addOn.price) > 0 ? [addOn] : pair;
    const subtotal = items.reduce((total, item) => total + item.price * item.quantity, 0);
    const savings = Math.min(subtotal, Math.max(0, savingsFor(items, subtotal)));
    purchase = {
      code, items, total: subtotal - savings, savings,
      minimum: minimum != null && currentSubtotal + subtotal < minimum ? minimum : undefined,
    };
  }

  return (
    <section data-pdp-bogo className="min-w-0 rounded-sm border border-border bg-[#faf8f5] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 inline-flex items-center gap-1.5 font-sans text-sm font-semibold text-[#333]">
          <Gift className="size-4 text-[#8b5f62]" aria-hidden="true" />{t("bogo")}
        </h2>
        <Link href={offerHref} className="py-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          {t("viewOffer")}
        </Link>
      </div>
      <div className="mt-1.5 mb-2 flex items-center justify-between gap-2">
        <p className="m-0 text-sm leading-snug text-muted-foreground">{t("bogoShortRule")}</p>
        {ordered.length > 1 && (
          <div className="flex shrink-0 gap-0.5">
            <button type="button" aria-label={t("previousOfferPair")} aria-controls={trackId}
              disabled={!nav.previous} onClick={() => move(-1)}
              className="grid size-9 place-items-center rounded-full border border-border bg-white text-muted-foreground enabled:hover:border-[#bfb6b0] focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40">
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button type="button" aria-label={t("nextOfferPair")} aria-controls={trackId}
              disabled={!nav.next} onClick={() => move(1)}
              className="grid size-9 place-items-center rounded-full border border-border bg-white text-muted-foreground enabled:hover:border-[#bfb6b0] focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40">
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      {minimum != null && minimum > 0 && (
        <p className="mb-2 text-xs text-muted-foreground">{t("minimum", { amount: price(minimum) })}</p>
      )}
      {choices.isPending && (
        <div role="status" className="flex gap-2">
          <span className="sr-only">{t("checkingPair")}</span>
          <span className="h-28 flex-1 rounded-sm bg-background motion-safe:animate-pulse" />
          <span className="h-28 flex-1 rounded-sm bg-background motion-safe:animate-pulse" />
        </div>
      )}
      {choices.isError && (
        <p role="status" className="text-xs text-muted-foreground">
          {t("pairCheckFailed")}{" "}
          <button type="button" onClick={() => void choices.refetch()} className="font-medium text-primary underline">
            {t("rewardRetry")}
          </button>
        </p>
      )}
      {choices.isSuccess && (
        <ul id={trackId} ref={track} aria-label={t("eligibleProducts")}
          className="m-0 flex snap-x snap-mandatory scroll-px-0.5 gap-3 overflow-x-auto p-0.5 [scrollbar-width:none]">
          {ordered.map(choice => {
            const currentItem = choice.variantId === trigger.variantId ? choice : trigger;
            const [paid, gift] = currentItem.price >= choice.price ? [currentItem, choice] : [choice, currentItem];
            const subtotal = paid.price + gift.price;
            const savings = getBogoDiscount([offer], [paid, gift], subtotal);
            return (
              <li key={choice.variantId} className="w-full shrink-0 list-none snap-start">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] grid-rows-[repeat(5,auto)] gap-x-1.5 gap-y-1 sm:gap-x-2">
                  {[paid, gift].map((item, index) => {
                    const isGift = index === 1 && savings >= item.price && savings > 0;
                    const name = formatStorefrontProductName(item.productName, locale);
                    const role = t(isGift ? "bogoGiftItem" : index === 0 ? "bogoBuyItem" : "bogoPairItem");
                    const itemPrice = price(isGift ? 0 : item.price);
                    return (
                      <Fragment key={index === 0 ? "paid" : "paired"}>
                        {index === 1 && (
                          <span aria-hidden="true" className="col-start-2 row-span-5 row-start-1 grid size-8 place-items-center self-center rounded-full border border-border bg-white text-muted-foreground shadow-sm sm:size-9">
                            <Plus className="size-[18px]" strokeWidth={2.5} />
                          </span>
                        )}
                        <button type="button" aria-label={`${quick("quickViewFor", { product: name })} · ${role} · ${itemPrice}`} aria-haspopup="dialog"
                          className={`${index === 0 ? "col-start-1" : "col-start-3"} row-span-5 row-start-1 grid min-w-0 grid-rows-subgrid gap-y-1 rounded-sm border border-border bg-white p-2 text-left hover:border-[#bfb6b0] focus-visible:outline-2 focus-visible:outline-primary`}
                          onClick={event => openPair(choice.variantId, item.variantId, event.currentTarget)}>
                          <span className={isGift
                            ? "w-fit self-start rounded-sm bg-[#f2e7e8] px-1.5 py-0.5 text-[10px] leading-tight font-semibold text-[#66474b] uppercase"
                            : "w-fit self-start px-0.5 py-0.5 text-[10px] leading-tight font-semibold text-muted-foreground uppercase"}>
                            {role}
                          </span>
                          <span className="relative block h-20 w-full overflow-hidden rounded-sm border border-black/5 bg-white sm:h-24">
                            {item.image && <Image src={item.image} alt="" fill sizes="96px" className="object-contain brightness-105" />}
                          </span>
                          <span className="text-[13px] leading-snug font-medium wrap-break-word">{name}</span>
                          {item.variantName && <span className="row-start-4 text-[11px] leading-tight text-muted-foreground">{item.variantName}</span>}
                          <span className="row-start-5 flex flex-wrap items-baseline gap-x-1.5 text-sm tabular-nums">
                            {isGift && <del className="text-xs text-muted-foreground">{price(item.price)}</del>}
                            <strong className={isGift ? "font-bold text-[#744d4c]" : "font-semibold text-[#333]"}>{itemPrice}</strong>
                          </span>
                        </button>
                      </Fragment>
                    );
                  })}
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                  {savings > 0 && (
                    <div className="tabular-nums">
                      <p className="m-0 text-sm font-medium text-[#333]">{t("pairSavings", { amount: price(savings) })}</p>
                      <p className="m-0 text-xs text-muted-foreground">{t("pairPrice")} {price(subtotal - savings)}</p>
                    </div>
                  )}
                  <button type="button" aria-haspopup="dialog" onClick={event => openPair(choice.variantId, gift.variantId, event.currentTarget)}
                    className="min-h-9 shrink-0 rounded-full border border-border bg-white px-3 text-xs font-medium text-[#514a47] hover:border-[#bfb6b0] hover:bg-[#f6f3f0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                    {t("bogoChoosePair")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {preview && purchase && (
        <ProductQuickView key={`${selection?.choiceId}:${preview.variantId}`} currency={currency} focusReturn={launcher}
          product={{
            id: preview.variantId, name: preview.productName, slug: preview.productSlug, image: preview.image,
            variants: [{
              id: preview.variantId, name: preview.variantName ?? "", sku: preview.sku,
              price: preview.price, imageUrl: preview.image ?? null,
            }],
          }}
          promotionPurchase={purchase} onClose={closeQuickView} onNavigate={closeQuickView} />
      )}
    </section>
  );
}
