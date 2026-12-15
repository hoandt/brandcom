"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import Image from "next/image";
import Link from "next/link";
import { Minus, Plus, Trash2, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn, formatPrice } from "@/lib/utils";
import { cartDiscoveryQueryOptions } from "@/lib/cart-discovery";
import type { CartItem } from "@/stores/cart-store";
import palette from "@/components/storefront/product-palette.module.css";
import { getBestBogoDiscount, getBogoReward } from "@/lib/voucher/bogo";
import { cartVouchersQueryOptions } from "@/lib/voucher/cart-vouchers";
import { getAutomaticShippingDiscount } from "@/lib/voucher/shipping-discount";
import { CartPromotions } from "./cart-promotions";
import { CartDiscoveryPanel } from "./cart-discovery-panel";

type DrawerOffer = {
  id: string;
  stock: number;
  pairCount: number | null;
  price: number;
  name: string;
  savings: number;
};

const quantityButtonClassName = "flex size-11 items-center justify-center rounded-full enabled:cursor-pointer enabled:hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40";

export function CartDrawer({
  open, onOpenChange, trigger, items, offers = [], productSlug, currency, subtotal, savings = 0, fromOffer, upgradeOffer, upgradePerk, gift, onUpgrade, onCheckout, onQuantityChange, onRemove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger?: ReactElement;
  items: CartItem[];
  offers?: DrawerOffer[];
  productSlug?: string;
  currency: string;
  subtotal: number;
  savings?: number;
  fromOffer?: DrawerOffer;
  upgradeOffer?: DrawerOffer;
  upgradePerk?: string;
  gift?: { name: string; quantity: number };
  onUpgrade?: () => void;
  onCheckout: () => void;
  onQuantityChange?: (variantId: string, delta: number) => void;
  onRemove: (variantId: string) => void;
}) {
  const t = useTranslations("ProductOffer");
  const checkoutT = useTranslations("Checkout");
  const locale = useLocale();
  const dealT = useTranslations("Promotions");
  const discoveryT = useTranslations("CartDiscovery");
  const [quickAdded, setQuickAdded] = useState<{ id: string; name: string }>();
  const cartPromotions = useQuery({
    ...cartVouchersQueryOptions(items.map(({ variantId }) => variantId)),
    enabled: open && items.length > 0,
  });
  const recommendations = useQuery({
    ...cartDiscoveryQueryOptions(items),
    enabled: open && items.length > 0,
  });
  const activeCartVouchers = cartPromotions.isError ? [] : cartPromotions.data ?? [];
  const { discount: bogoDiscount, offer: appliedBogo } = getBestBogoDiscount(
    activeCartVouchers, items, subtotal,
  );
  const autoFreeShipping = getAutomaticShippingDiscount(activeCartVouchers, {
    subtotal,
    shippingFee: 1,
  }).benefit?.type === "free_shipping";
  const money = (amount: number) => formatPrice(amount, locale, currency);
  const scrollArea = useRef<HTMLDivElement>(null);
  const reserveFooterSpace = useCallback((footer: HTMLDivElement | null) => {
    const drawer = footer?.parentElement;
    if (!footer || !drawer) return;

    // Keep the scroll area clear of the footer as discounts and safe-area padding change.
    const measure = () => drawer.style.setProperty("--cart-footer-height", `${footer.getBoundingClientRect().height}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(footer, { box: "border-box" });
    return () => observer.disconnect();
  }, []);
  const featuredId = quickAdded?.id ?? fromOffer?.id;
  const featuredItem = items.find(({ variantId }) => variantId === featuredId);
  const orderedItems = featuredItem ? [featuredItem, ...items.filter((item) => item !== featuredItem)] : items;
  const close = () => onOpenChange(false);

  useLayoutEffect(() => {
    if (open && scrollArea.current) scrollArea.current.scrollTop = 0;
  }, [open, featuredId]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {trigger && <SheetTrigger render={trigger} />}
      <SheetContent
        showCloseButton={false}
        className={cn(
          palette.theme, palette.quiet,
          "max-w-[450px] gap-0 overflow-hidden bg-background [--cart-inset:max(clamp(0.875rem,4.45vw,1.25rem),env(safe-area-inset-left),env(safe-area-inset-right))]",
          "data-[side=right]:h-dvh data-[side=right]:w-full data-[side=right]:border-l-0 data-[side=right]:sm:max-w-[450px] data-[side=right]:sm:rounded-none",
        )}
      >
        <SheetHeader className="shrink-0 flex-row items-center justify-between gap-3 border-b border-border px-[var(--cart-inset)] pt-[calc(0.375rem+env(safe-area-inset-top))] pb-1.5">
          <SheetTitle className="m-0 text-[1.375rem] leading-tight font-normal">{t("cartTitle")}</SheetTitle>
          <SheetDescription className="sr-only">{t("cartDescription")}</SheetDescription>
          <SheetClose render={<Button variant="ghost" size="icon" className="-mr-2 size-11" aria-label={t("closeCart")} />}>
            <X className="size-5" aria-hidden="true" />
          </SheetClose>
        </SheetHeader>

        <div ref={scrollArea} className="mb-[var(--cart-footer-height,0px)] min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-[var(--cart-inset)] pb-5">
          {items.length === 0 && <p className="py-6 text-muted-foreground">{t("cartEmpty")}</p>}
          <ul className="divide-y divide-border">
            {orderedItems.map((item) => {
              const offer = offers.find((variant) => variant.id === item.variantId);
              const slug = item.productSlug || (offer ? productSlug : undefined);
              const href = slug
                ? `/${locale}/products/${encodeURIComponent(slug)}#top`
                : `/${locale}/products?variantId=${encodeURIComponent(item.variantId)}`;
              const itemLabel = item.variantName ? `${item.productName} · ${item.variantName}` : item.productName;
              const upgrade = fromOffer?.id === item.variantId && fromOffer.pairCount && upgradeOffer?.pairCount ? {
                additionalPairs: upgradeOffer.pairCount - fromOffer.pairCount,
                priceDifference: upgradeOffer.price - item.price,
                variant: upgradeOffer.name,
                savings: upgradeOffer.savings,
              } : undefined;

              return (
                <li key={item.variantId} className="flex items-start gap-2.5 pt-3.5 pb-4 min-[360px]:gap-3.5" data-cart-item={item.variantId}>
                  <Link href={href} prefetch={false} onNavigate={close} tabIndex={-1} aria-hidden="true"
                    className="relative size-[clamp(3.5rem,17vw,4.75rem)] shrink-0 overflow-hidden rounded-lg bg-[var(--pdp-blush)] hover:opacity-90">
                    {item.image && <Image src={item.image} alt="" fill sizes="(max-width: 329px) 56px, (max-width: 447px) 17vw, 76px" className="object-cover" />}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <Link href={href} prefetch={false} onNavigate={close}
                          className="block w-fit rounded-sm text-base leading-snug font-medium wrap-anywhere underline-offset-2 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary min-[400px]:text-[1.0625rem]">
                          {item.productName}
                        </Link>
                        <p className="mt-1 text-sm leading-snug wrap-anywhere text-muted-foreground empty:hidden">
                          {[item.variantName, item.sku?.trim() && `SKU ${item.sku}`].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <div className="flex max-w-[50%] shrink-0 flex-col items-end">
                        <span className="text-right text-sm leading-snug font-semibold wrap-anywhere tabular-nums min-[400px]:text-[1.0625rem]">
                          {money(item.price * item.quantity)}
                        </span>
                        <Button type="button" variant="ghost" size="icon" className="-mr-1 size-11 text-muted-foreground"
                          aria-label={t("removeCartItem", { item: itemLabel })} onClick={() => onRemove(item.variantId)}>
                          <Trash2 className="size-[1.125rem]" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                    {offer && onQuantityChange ? (
                      <div className="mt-1 inline-flex items-center rounded-full border border-border" role="group" aria-label={t("quantity")}>
                        <button type="button" className={quantityButtonClassName}
                          aria-label={t("decreaseQuantity")} onClick={() => onQuantityChange(item.variantId, -1)}>
                          <Minus className="size-4" aria-hidden="true" />
                        </button>
                        <span className="min-w-6 text-center text-base tabular-nums">{item.quantity}</span>
                        <button type="button" className={quantityButtonClassName}
                          aria-label={t("increaseQuantity")} disabled={item.quantity >= offer.stock} onClick={() => onQuantityChange(item.variantId, 1)}>
                          <Plus className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : <p className="text-sm tabular-nums text-muted-foreground">× {item.quantity}</p>}
                    {upgrade && onUpgrade && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/20 bg-[var(--pdp-bundle-tint)] px-3 py-3.5 min-[400px]:gap-2.5 min-[400px]:px-3.5">
                        <div className="min-w-0 flex-[1_1_9rem] wrap-anywhere">
                          <p className="text-[0.9375rem] leading-snug font-semibold text-primary min-[400px]:text-base">{t("bundleUpgradeTarget", { variant: upgrade.variant })}</p>
                          <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted-foreground min-[400px]:text-sm">
                            {t("bundleUpgrade", {
                              count: upgrade.additionalPairs,
                              price: `${upgrade.priceDifference >= 0 ? "+" : "−"}${money(Math.abs(upgrade.priceDifference))}`,
                            })}
                          </p>
                          {(upgradePerk || upgrade.savings > 0) && (
                            <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
                              {upgradePerk ?? t("upgradeSavings", { price: money(upgrade.savings) })}
                            </p>
                          )}
                        </div>
                        <Button type="button" variant="outline" size="sm" onClick={onUpgrade}
                          aria-label={t("bundleUpgradeFor", { product: item.productName, variant: upgrade.variant })}
                          className="ml-auto h-auto min-h-11 max-w-full px-3 py-2 text-center tracking-normal min-[400px]:px-3.5">
                          {t("upgradeAction")}
                        </Button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
            {gift && (
              <li className="flex items-center justify-between gap-3 py-4">
                <div>
                  <p className="text-sm font-medium">{gift.name} <span className="text-muted-foreground">× {gift.quantity}</span></p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t("includedGift")}</p>
                </div>
                <span className="text-sm font-semibold tabular-nums">{money(0)}</span>
              </li>
            )}
          </ul>
          {items.length > 0 && (
            <CartPromotions
              query={cartPromotions}
              bogoDiscount={bogoDiscount}
              subtotal={subtotal}
              currency={currency}
              onContinueShopping={close}
            />
          )}
          {open && items.length > 0 && (
            <CartDiscoveryPanel query={recommendations} currency={currency} onNavigate={close}
              onAdded={(id, name) => {
                setQuickAdded({ id, name });
                if (scrollArea.current) scrollArea.current.scrollTop = 0;
              }} />
          )}
          <span className="sr-only" role="status">{quickAdded && discoveryT("added", { product: quickAdded.name })}</span>
        </div>

        <SheetFooter ref={reserveFooterSpace} className="absolute inset-x-0 bottom-0 gap-3.5 border-t border-border bg-background px-[var(--cart-inset)] pt-4 pb-[calc(0.625rem+env(safe-area-inset-bottom))]">
          {savings > 0 && (
            <div className="flex items-baseline justify-between gap-3 text-base text-muted-foreground">
              <span>{t("cartSavings")}</span>
              <span className="whitespace-nowrap tabular-nums">{money(savings)}</span>
            </div>
          )}
          {bogoDiscount > 0 && (
            <div className="flex items-baseline justify-between gap-3 text-sm text-primary">
              <span>{getBogoReward(appliedBogo?.benefit) ? dealT("rewardDiscount") : dealT("bogo")}</span>
              <span className="whitespace-nowrap tabular-nums">−{money(bogoDiscount)}</span>
            </div>
          )}
          {autoFreeShipping && (
            <div className="flex items-baseline justify-between gap-3 text-sm text-primary">
              <span>{checkoutT("deliveryCharge")}</span>
              <span className="font-medium">{checkoutT("free")}</span>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-3 text-lg font-semibold" aria-live="polite">
            <span>{t("subtotal")}</span>
            <span className="whitespace-nowrap tabular-nums">{money(subtotal - bogoDiscount)}</span>
          </div>
          <Button type="button" size="lg" disabled={items.length === 0} onClick={onCheckout} className="w-full font-semibold tracking-normal shadow-none">
            {t("checkout")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
