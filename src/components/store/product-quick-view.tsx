"use client";

import { useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShoppingBag, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import Link from "next/link";
import { productActivityQueryOptions } from "@/components/storefront/product-urgency";
import palette from "@/components/storefront/product-palette.module.css";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cartDiscoveryQueryKey, type CartDiscoveryProduct } from "@/lib/cart-discovery";
import { cn, formatPrice, formatStorefrontProductName } from "@/lib/utils";
import { getBestBogoDiscount } from "@/lib/voucher/bogo";
import { cartVouchersQueryOptions } from "@/lib/voucher/cart-vouchers";
import { useCartStore } from "@/stores/cart-store";
import { PromotionItemsButton, type PromotionItem } from "./promotion-items-button";

type PromotionPurchase = {
  code: string;
  items: PromotionItem[];
  total: number;
  savings: number;
  minimum?: number | null;
};

export function ProductQuickView({ product, currency, focusReturn, onClose, onNavigate, onAdded, promotionPurchase }: {
  product: CartDiscoveryProduct;
  currency: string;
  focusReturn: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onNavigate: () => void;
  onAdded?: (variantId: string, productName: string) => void;
  promotionPurchase?: PromotionPurchase;
}) {
  const t = useTranslations("CartDiscovery");
  const productT = useTranslations("Product");
  const deals = useTranslations("Promotions");
  const locale = useLocale();
  const client = useQueryClient();
  const [selectedId, setSelectedId] = useState(product.variants.length === 1 ? product.variants[0].id : "");
  const activityOptions = productActivityQueryOptions(product.slug);
  const activity = useQuery({ ...activityOptions, refetchOnMount: "always", refetchInterval: false });
  const cart = useCartStore(state => state.items);
  const variant = product.variants.find(({ id }) => id === selectedId);
  const amount = variant ? (activity.data?.prices[variant.id] ?? variant.price) : undefined;
  const payable = amount === undefined ? undefined : Math.max(0, amount - (product.promotion?.savings ?? 0));
  const cartQuantity = (id: string) => cart.find(item => item.variantId === id)?.quantity ?? 0;
  const canAdd = (id: string) => {
    const quantity = promotionPurchase ? (promotionPurchase.items.find(item => item.variantId === id)?.quantity ?? 0) : 1;
    return (activity.data?.stock[id] ?? 0) >= cartQuantity(id) + quantity;
  };
  const atLimit = Boolean(variant && activity.isSuccess && (activity.data.stock[variant.id] ?? 0) > 0 && !canAdd(variant.id));
  const title = formatStorefrontProductName(product.name, locale);
  const href = `/${locale}/products/${product.slug}${selectedId ? `?variant=${encodeURIComponent(selectedId)}` : ""}#top`;
  const photo = variant?.imageUrl || product.image;
  const money = (value: number) => formatPrice(value, locale, currency);
  const promotionQuantity = promotionPurchase?.items.reduce((count, item) => count + item.quantity, 0) ?? 0;

  const add = useMutation({
    mutationFn: async () => {
      if (!variant) return;
      const initialCart = useCartStore.getState().items;
      const [live, offers] = await Promise.all([
        client.fetchQuery({ ...activityOptions, staleTime: 0 }),
        product.promotion ? client.fetchQuery({
          ...cartVouchersQueryOptions([...initialCart.map(item => item.variantId), variant.id]), staleTime: 0,
        }) : [],
      ]).catch(() => { throw new Error(t("addError")); });

      const store = useCartStore.getState();
      const quantity = store.items.find(item => item.variantId === variant.id)?.quantity ?? 0;
      if (!(live.stock[variant.id] > quantity)) throw new Error(t("stockLimit"));
      const price = live.prices[variant.id];
      if (price == null || price !== amount) throw new Error(t("priceChanged"));

      const item = {
        variantId: variant.id, variantName: variant.name, sku: variant.sku, productName: product.name,
        productSlug: product.slug, price, quantity: 1, image: photo,
      };
      if (product.promotion) {
        if (initialCart !== store.items) throw new Error(t("offerChanged"));
        const subtotal = store.items.reduce((total, current) => total + current.price * current.quantity, 0);
        const before = getBestBogoDiscount(offers, store.items, subtotal);
        const after = getBestBogoDiscount(offers, [...store.items, item], subtotal + price);
        if (after.offer?.id !== product.promotion.offerId || after.discount - before.discount < product.promotion.savings) {
          throw new Error(t("offerChanged"));
        }
      }
      store.addItem(item);
      return variant.id;
    },
    onSuccess: id => { if (id) onAdded?.(id, title); },
    onError: () => { void client.invalidateQueries({ queryKey: cartDiscoveryQueryKey }); },
  });

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent showCloseButton={false} finalFocus={focusReturn} portalClassName="relative z-[60]"
        className={cn(palette.theme, palette.quiet, "max-h-[calc(100dvh-2rem)] gap-3 overflow-y-auto rounded-sm bg-background p-3.5 sm:max-w-md")}>
        <div className="flex items-start gap-3 pr-9">
          <div className="relative aspect-square w-20 shrink-0 overflow-hidden rounded-sm bg-primary/5">
            {photo && <Image src={photo} alt="" fill sizes="80px" className="object-contain" />}
          </div>
          <div className="min-w-0 space-y-1.5">
            <DialogTitle className="m-0 font-sans text-lg leading-snug font-semibold">{title}</DialogTitle>
            <DialogDescription>
              {promotionPurchase
                ? deals(promotionQuantity === 1 ? "bogoCompletePair" : "bogoShortRule")
                : t(product.promotion ? "offerQuickView" : "chooseVariant")}
            </DialogDescription>
            <Link href={href} onNavigate={onNavigate} prefetch={false} className="inline-block text-xs font-medium text-primary underline-offset-2 hover:underline">
              {t("productDetails")}
            </Link>
          </div>
        </div>
        <DialogClose render={<Button type="button" variant="ghost" size="icon-sm" aria-label={t("closeQuickView")} className="absolute top-2 right-2" />}>
          <X className="size-4" aria-hidden="true" />
        </DialogClose>
        {activity.isPending ? (
          <div role="status" className="space-y-2">
            <span className="sr-only">{t("loading")}</span>
            <div className="h-10 bg-muted motion-safe:animate-pulse" />
          </div>
        ) : activity.isError ? (
          <p role="alert" className="text-xs text-muted-foreground">
            {t("productError")}{" "}
            <button type="button" className="font-medium text-primary underline" onClick={() => void activity.refetch()}>{t("retry")}</button>
          </p>
        ) : (
          <fieldset className="m-0 grid gap-1.5 border-0 p-0">
            <legend className="sr-only">{productT("variantLabel")}</legend>
            {product.variants.map(option => {
              const regular = activity.data.prices[option.id] ?? option.price;
              const savings = product.promotion?.savings ?? 0;
              const available = canAdd(option.id);
              return (
                <label key={option.id} className={cn("flex min-h-11 items-center gap-2 border px-2 py-1.5 text-sm",
                  option.id === selectedId ? "border-primary bg-primary/5" : "border-border")}>
                  <input type="radio" name="quick-view-variant" checked={option.id === selectedId}
                    disabled={!available || add.isPending} onChange={() => { setSelectedId(option.id); add.reset(); }}
                    className="accent-primary" />
                  <span className="min-w-0 flex-1">{option.name}</span>
                  <span className="flex shrink-0 items-baseline gap-1 text-xs tabular-nums text-primary">
                    {available && savings > 0 && <del className="text-muted-foreground">{money(regular)}</del>}
                    {available ? money(Math.max(0, regular - savings))
                      : (activity.data.stock[option.id] ?? 0) > 0 ? t("stockLimit") : productT("outOfStock")}
                  </span>
                </label>
              );
            })}
          </fieldset>
        )}
        {add.isError && <p role="alert" className="text-xs text-destructive">{add.error.message}</p>}
        {atLimit && !add.isError && <p role="status" className="text-xs text-muted-foreground">{t("stockLimit")}</p>}
        {promotionPurchase ? (
          <div className="grid gap-2">
            {promotionPurchase.savings > 0 ? (
              <div className="grid gap-1 border-t border-border pt-2">
                {promotionPurchase.items.map(item => (
                  <div key={item.variantId} className="flex justify-between gap-2 text-xs text-muted-foreground">
                    <span>{formatStorefrontProductName(item.productName, locale)}{item.variantName && ` · ${item.variantName}`}</span>
                    <span className="shrink-0 tabular-nums">× {item.quantity}</span>
                  </div>
                ))}
                <p className="text-xs font-medium text-primary">{deals("pairSavings", { amount: money(promotionPurchase.savings) })}</p>
              </div>
            ) : promotionPurchase.minimum ? (
              <p className="text-xs text-muted-foreground">{deals("minimum", { amount: money(promotionPurchase.minimum) })}</p>
            ) : (
              <p className="text-xs text-muted-foreground">{deals("pairChanged")}</p>
            )}
            <PromotionItemsButton code={promotionPurchase.code} items={promotionPurchase.items} total={promotionPurchase.total}
              label={promotionQuantity > 1
                ? deals("addRewardPair", { price: money(promotionPurchase.total) })
                : t("addAtPrice", { price: money(promotionPurchase.total) })}
              disabled={!variant || !activity.isSuccess || !canAdd(variant.id) || promotionPurchase.savings <= 0}
              onAdded={onClose} />
          </div>
        ) : (
          <Button type="button" className="h-11 gap-2 px-3" disabled={!variant || !activity.isSuccess || !canAdd(variant.id) || add.isPending}
            onClick={() => add.mutate()}>
            <ShoppingBag className="size-4" aria-hidden="true" />
            {add.isPending ? t("adding") : payable === undefined ? productT("addToBag") : t("addAtPrice", { price: money(payable) })}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
