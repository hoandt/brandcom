"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ChevronDown, Minus, Plus, ShoppingBag, Star } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cartDiscoveryQueryKey } from "@/lib/cart-discovery";
import { getReelPackSavings, getReelSwatch, getReelVariantOptions } from "@/lib/reel-variants";
import type { ReelProduct, ReelPurchase, ReelPurchaseDetails, ReelPurchaseProduct, ReelSizeGuideEntry, ReelVariant } from "@/lib/reels";
import { cn, formatPrice, formatSalesCount, formatStorefrontProductName } from "@/lib/utils";
import { useCartStore } from "@/stores/cart-store";
import { productActivityQueryOptions } from "./product-urgency";

function productQuery(slug: string) {
  return {
    queryKey: ["reel-purchase", slug] as const,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<ReelPurchaseDetails> => {
      const response = await fetch(`/api/storefront/reels/products/${encodeURIComponent(slug)}?part=product`, { signal });
      if (!response.ok) throw new Error("Reel product unavailable");
      return response.json();
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  };
}

function relatedProductQuery(slug: string) {
  return {
    queryKey: ["reel-purchase-suggestion", slug] as const,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Pick<ReelPurchase, "suggestion">> => {
      const response = await fetch(`/api/storefront/reels/products/${encodeURIComponent(slug)}?part=suggestion`, { signal });
      if (!response.ok) throw new Error("Related reel product unavailable");
      return response.json();
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  };
}

function RelatedProductSkeleton() {
  const t = useTranslations("ReelsPage");
  return (
    <div data-reel-related-skeleton role="status" className="space-y-1.5 border-t border-border pt-2.5">
      <span className="sr-only">{t("relatedProductLoading")}</span>
      <p aria-hidden className="text-xs font-semibold text-muted-foreground">{t("pairWith")}</p>
      <div aria-hidden className="flex items-center gap-2 rounded-lg border border-border p-1.5">
        <Skeleton className="size-12 shrink-0 bg-primary/10 motion-reduce:animate-none" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <Skeleton className="h-3 w-4/5 bg-primary/10 motion-reduce:animate-none" />
          <Skeleton className="h-3 w-1/3 bg-primary/10 motion-reduce:animate-none" />
        </div>
        <Skeleton className="h-7 w-14 shrink-0 bg-primary/10 motion-reduce:animate-none" />
      </div>
    </div>
  );
}

function ProductPhoto({ image, compact = false }: { image?: string; compact?: boolean }) {
  const size = compact ? 48 : 72;
  return (
    <span className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-primary", compact ? "size-12" : "size-[72px]")}>
      {image ? <Image src={image} alt="" fill sizes={`${size}px`} className="object-cover" /> : <ShoppingBag size={19} aria-hidden />}
    </span>
  );
}

function ReelSizeGuide({ entries, name, href }: { entries: ReelSizeGuideEntry[]; name: string; href: string }) {
  const t = useTranslations("ReelsPage");
  const cartT = useTranslations("CartDiscovery");
  return (
    <Dialog>
      <DialogTrigger className="ml-auto min-h-11 px-0.5 text-[11px] font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2">
        {t("sizeGuide")}
      </DialogTrigger>
      <DialogContent portalClassName="relative z-[60]">
        <DialogHeader>
          <DialogTitle className="font-sans text-base font-semibold">{t("sizeGuide")}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>
        {entries.length ? (
          <dl className="divide-y divide-border border-y border-border">
            {entries.map(({ size, kind, measurement }) => (
              <div className="grid grid-cols-[minmax(3.5rem,auto)_1fr_auto] items-center gap-2 py-2 text-sm" key={`${size}:${kind}`}>
                <dt className="font-semibold">{size}</dt>
                <dd className="text-xs text-muted-foreground">{t(kind === "length" ? "sizeLength" : "sizeMeasurement")}</dd>
                <dd className="font-semibold tabular-nums">{measurement}</dd>
              </div>
            ))}
          </dl>
        ) : <p className="text-sm text-muted-foreground">{t("sizeGuideFallback")}</p>}
        <Link href={href} prefetch={false} className="inline-flex min-h-9 w-fit items-center gap-1.5 text-xs font-semibold text-primary hover:underline">
          {cartT("productDetails")} <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </DialogContent>
    </Dialog>
  );
}

function PurchaseOptions({ data, related, locale, onAdded }: {
  data: ReelPurchaseDetails;
  related: { product: ReelPurchaseProduct | null; isPending: boolean; retry?: () => void };
  locale: string;
  onAdded: (productSlug: string) => void;
}) {
  const t = useTranslations("ReelsPage");
  const cartT = useTranslations("CartDiscovery");
  const productT = useTranslations("Product");
  const offerT = useTranslations("ProductOffer");
  const priceT = useTranslations("Homepage.productSelection");
  const client = useQueryClient();
  const [selectedId, setSelectedId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [showPairOptions, setShowPairOptions] = useState(false);
  const [pairId, setPairId] = useState("");
  const pairSelectId = useId();
  const cart = useCartStore((state) => state.items);
  const { product, rating, currency } = data;
  const suggestion = related.product;
  const sales = useQuery({
    ...productActivityQueryOptions(product.slug),
    select: ({ sold }) => sold,
    staleTime: 5 * 60_000,
    refetchInterval: false,
  });
  const sold = sales.data ?? 0;
  const { variants, groups } = getReelVariantOptions(product.variants);
  const available = (variant: ReelVariant) => Math.max(0, variant.stock - (cart.find((item) => item.variantId === variant.id)?.quantity ?? 0));
  const canAdd = (variant: ReelVariant) => available(variant) > 0;
  const selected = variants.find(({ id }) => id === selectedId) ?? variants.find(canAdd) ?? variants[0];
  const maxQuantity = selected ? available(selected) : 0;
  const selectedQuantity = Math.max(1, Math.min(quantity, maxQuantity));
  const formatName = (name: string) => formatStorefrontProductName(name, locale);
  const money = (amount: number) => formatPrice(amount, locale, currency);
  const href = `/${locale}/products/${encodeURIComponent(product.slug)}${selected ? `?variant=${encodeURIComponent(selected.id)}` : ""}#top`;

  const add = useMutation({
    mutationFn: async ({ item, variant, quantity = 1 }: { item: ReelPurchaseProduct; variant: ReelVariant; quantity?: number }) => {
      const live = await client.fetchQuery({ ...productActivityQueryOptions(item.slug), staleTime: 0 })
        .catch(() => { throw new Error(cartT("addError")); });
      const store = useCartStore.getState();
      const inCart = store.items.find(({ variantId }) => variantId === variant.id)?.quantity ?? 0;
      if (!(live.stock[variant.id] >= inCart + quantity)) throw new Error(cartT("stockLimit"));
      const price = live.prices[variant.id];
      if (price == null || price !== variant.price) throw new Error(cartT("priceChanged"));

      store.addItem({
        variantId: variant.id,
        variantName: variant.name,
        sku: variant.sku,
        productName: item.name,
        productSlug: item.slug,
        price,
        quantity,
        image: variant.imageUrl || item.image,
      });
    },
    onSuccess: (_, { item }) => {
      void client.invalidateQueries({ queryKey: cartDiscoveryQueryKey });
      onAdded(item.slug);
    },
    onError: (_error, { item }) => {
      void client.invalidateQueries({ queryKey: productQuery(product.slug).queryKey });
      if (item.slug !== product.slug) {
        void client.invalidateQueries({ queryKey: productQuery(item.slug).queryKey });
        void client.invalidateQueries({ queryKey: relatedProductQuery(product.slug).queryKey });
      }
    },
  });

  const variantFor = (group: number, value: string) => {
    const options = variants.filter((variant) =>
      canAdd(variant) && variant.options[group] === value &&
      variant.options.slice(0, group).every((option, axis) => option === selected?.options[axis]),
    );
    return options.find((variant) =>
      variant.options.slice(group + 1).every((option, axis) => option === selected?.options[group + axis + 1]),
    ) ?? options[0];
  };
  const pairOptions = suggestion?.variants.filter(canAdd) ?? [];
  const suggestedVariant = pairOptions.length === 1 ? pairOptions[0] : undefined;
  const selectedPair = pairOptions.find(({ id }) => id === pairId);
  const suggestedPrices = pairOptions.map(({ price }) => price);
  const lowestPairPrice = suggestedPrices.length ? money(Math.min(...suggestedPrices)) : "";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 pt-1 pb-3">
        <div className="flex items-start gap-3">
          <ProductPhoto image={selected?.imageUrl || product.image} />
          <div className="min-w-0">
            <p className="font-sans text-sm font-semibold leading-snug">{formatName(product.name)}</p>
            {(rating || sold > 0 || sales.isPending || sales.isError) && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {rating && (
                  <span role="img" className="inline-flex items-center gap-1"
                    aria-label={t("rating", { average: rating.average.toFixed(1), count: rating.total })}>
                    <Star className="size-3 fill-primary text-primary" aria-hidden />
                    <span aria-hidden>{new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating.average)} ({rating.total})</span>
                  </span>
                )}
                {sales.isPending && (
                  <span role="status" className="inline-flex items-center">
                    <Skeleton aria-hidden className="h-3 w-14 bg-primary/10 motion-reduce:animate-none" />
                    <span className="sr-only">{t("salesLoading")}</span>
                  </span>
                )}
                {sales.isError && sold === 0 && <span role="status" className="sr-only">{t("salesUnavailable")}</span>}
                {sold > 0 && (
                  <span className={cn("font-medium", rating && "border-s border-border ps-2")}>
                    {offerT("soldCount", { count: formatSalesCount(sold, locale) })}
                  </span>
                )}
              </div>
            )}
            {selected && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="m-0 font-semibold tabular-nums text-primary">{money(selected.price)}</p>
                <span className="text-xs text-muted-foreground">
                  {maxQuantity ? t("inStock") : selected.stock > 0 ? cartT("stockLimit") : productT("outOfStock")}
                </span>
              </div>
            )}
          </div>
        </div>
        {groups.map(({ kind, values }, group) => values.length > 0 && (
          <fieldset key={group} className="space-y-1.5" disabled={add.isPending}>
            <legend className="w-full text-xs font-medium text-muted-foreground">
              <span className="flex items-center gap-2">
                <span>{kind === "variant" ? productT("variantLabel") : t(kind)}</span>
                {kind === "size" && <ReelSizeGuide entries={data.sizeGuide ?? []} name={formatName(product.name)} href={href} />}
              </span>
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {values.map((value) => {
                const next = variantFor(group, value);
                const active = selected?.options[group] === value;
                const saving = next && kind === "pack" && value === values.at(-1) ? getReelPackSavings(next, group, variants) : undefined;
                return (
                  <button key={value} type="button" aria-pressed={active} disabled={!next}
                    title={saving ? t("packSavingsBasis", saving) : undefined}
                    className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40", active ? "border-primary bg-primary/5 text-primary" : "border-border")}
                    onClick={() => { if (next) { setSelectedId(next.id); setQuantity(1); add.reset(); } }}>
                    {kind === "tone" && <span className="size-3.5 rounded-full border border-foreground/20" style={{ backgroundColor: getReelSwatch(value) }} aria-hidden />}
                    {value}
                    {saving && (
                      <>
                        <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary" aria-hidden>
                          {t("packSavingsBadge", { percent: saving.percent })}
                        </span>
                        <span className="sr-only">{t("packSavingsBasis", saving)}</span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium">{t("quantity")}</span>
          <div className="flex items-center rounded-full border border-border">
            <button type="button" className="grid size-11 place-items-center disabled:opacity-40" aria-label={offerT("decreaseQuantity")}
              disabled={selectedQuantity <= 1 || add.isPending} onClick={() => setQuantity(selectedQuantity - 1)}><Minus size={14} aria-hidden /></button>
            <output className="min-w-6 text-center text-sm tabular-nums" aria-label={t("quantity")}>{selectedQuantity}</output>
            <button type="button" className="grid size-11 place-items-center disabled:opacity-40" aria-label={offerT("increaseQuantity")}
              disabled={selectedQuantity >= maxQuantity || add.isPending} onClick={() => setQuantity(selectedQuantity + 1)}><Plus size={14} aria-hidden /></button>
          </div>
        </div>
        {related.isPending && <RelatedProductSkeleton />}
        {related.retry && (
          <p role="status" className="border-t border-border pt-2.5 text-xs text-muted-foreground">
            {t("relatedProductError")} <button type="button" className="min-h-9 font-semibold text-primary underline" onClick={related.retry}>{cartT("retry")}</button>
          </p>
        )}
        {suggestion && suggestedPrices.length > 0 && (
          <div className="space-y-1.5 border-t border-border pt-2.5">
            <p className="text-xs font-semibold text-muted-foreground">{t("pairWith")}</p>
            <div className="flex items-center gap-2 rounded-lg border border-border p-1.5">
              <ProductPhoto image={suggestion.image} compact />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-xs font-semibold leading-snug">{formatName(suggestion.name)}</p>
                {suggestedVariant && <p className="mt-0.5 text-[11px] text-muted-foreground">{suggestedVariant.name}</p>}
                <p className="mt-0.5 text-xs text-primary">
                  {Math.max(...suggestedPrices) > Math.min(...suggestedPrices) ? priceT("fromPrice", { price: lowestPairPrice }) : lowestPairPrice}
                </p>
              </div>
              <Button type="button" size="xs" variant="outline" className="gap-1 rounded-lg px-2 tracking-normal" disabled={add.isPending}
                aria-expanded={suggestedVariant ? undefined : showPairOptions}
                aria-controls={suggestedVariant ? undefined : pairSelectId}
                onClick={() => {
                  if (suggestedVariant) add.mutate({ item: suggestion, variant: suggestedVariant });
                  else setShowPairOptions((open) => !open);
                }}>
                {showPairOptions && !suggestedVariant ? <ChevronDown className="size-3" aria-hidden /> : <Plus className="size-3" aria-hidden />}
                {t(suggestedVariant ? "add" : "choose")}
              </Button>
            </div>
            {showPairOptions && !suggestedVariant && (
              <div id={pairSelectId} className="flex gap-1.5 rounded-lg bg-muted/55 p-1.5">
                <select aria-label={t("pairVariant")} value={selectedPair?.id ?? ""} disabled={add.isPending}
                  className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-1.5 text-xs"
                  onChange={(event) => { setPairId(event.target.value); add.reset(); }}>
                  <option value="" disabled>{t("pairVariant")}</option>
                  {pairOptions.map((variant) => <option value={variant.id} key={variant.id}>{variant.name} · {money(variant.price)}</option>)}
                </select>
                <Button type="button" size="xs" className="h-9 shrink-0 gap-1 rounded-md px-2 tracking-normal"
                  disabled={!selectedPair || add.isPending} onClick={() => { if (selectedPair) add.mutate({ item: suggestion, variant: selectedPair }); }}>
                  <Plus className="size-3" aria-hidden /> {t("add")}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="grid shrink-0 gap-2 border-t border-border bg-background p-3">
        {add.isError && <p role="alert" className="text-xs text-destructive">{add.error.message}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal rounded-lg px-2 tracking-normal" disabled={!maxQuantity || add.isPending}
            onClick={() => { if (selected) add.mutate({ item: product, variant: selected, quantity: selectedQuantity }); }}>
            {add.isPending ? cartT("adding") : maxQuantity ? productT("addToBag") : productT("outOfStock")}
          </Button>
          <Link href={href} prefetch={false} className={cn(buttonVariants(), "h-auto min-h-11 whitespace-normal rounded-lg px-2 tracking-normal")}>
            {t("viewProduct")}
          </Link>
        </div>
      </div>
    </div>
  );
}

export function ReelBuyBox({ product, locale, onAdded }: {
  product: ReelProduct;
  locale: string;
  onAdded: (productSlug: string) => void;
}) {
  const cartT = useTranslations("CartDiscovery");
  const { slug } = product;
  const query = useQuery(productQuery(slug));
  const related = useQuery(relatedProductQuery(slug));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {query.data ? (
        <PurchaseOptions key={slug} data={query.data} locale={locale} onAdded={onAdded}
          related={{
            product: related.data?.suggestion ?? null,
            isPending: related.isPending,
            retry: related.isError && !related.data ? () => void related.refetch() : undefined,
          }} />
      ) : query.isError ? (
        <p role="alert" className="px-3 text-xs text-muted-foreground">
          {cartT("productError")} <button type="button" className="min-h-9 font-semibold text-primary underline" onClick={() => void query.refetch()}>{cartT("retry")}</button>
        </p>
      ) : (
        <div role="status" className="space-y-2 overflow-auto px-3">
          <span className="sr-only">{cartT("loading")}</span>
          <div className="flex items-start gap-3">
            <ProductPhoto image={product.image} />
            <div className="min-w-0">
              <p className="font-sans text-sm font-semibold leading-snug">{product.title}</p>
              <p className="mt-1.5 text-sm font-semibold tabular-nums text-primary">{product.price}</p>
            </div>
          </div>
          <Skeleton aria-hidden className="h-11 w-full bg-primary/10 motion-reduce:animate-none" />
          {related.isPending && <RelatedProductSkeleton />}
        </div>
      )}
    </div>
  );
}
