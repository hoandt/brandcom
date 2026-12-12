"use client";

import { useRef, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
import type { CartDiscovery, CartDiscoveryProduct } from "@/lib/cart-discovery";
import { cn, formatPrice, formatStorefrontProductName } from "@/lib/utils";
import { ProductQuickView } from "./product-quick-view";

const railClassName = "m-0 flex snap-x snap-mandatory scroll-px-0.5 gap-2.5 overflow-x-auto overscroll-x-contain p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
const cardWidth = "w-[42%] min-w-30 max-w-[10.75rem] shrink-0 snap-start";

export function CartDiscoveryPanel({ query, currency, onAdded, onNavigate }: {
  query: UseQueryResult<CartDiscovery>;
  currency: string;
  onAdded: (variantId: string, productName: string) => void;
  onNavigate: () => void;
}) {
  const t = useTranslations("CartDiscovery");
  const deal = useTranslations("Promotions");
  const locale = useLocale();
  const [selected, setSelected] = useState<CartDiscoveryProduct>();
  const launcher = useRef<HTMLButtonElement | null>(null);
  const products = query.data?.suggested.filter(({ variants }) => variants.length > 0) ?? [];

  return (
    <>
      {(query.isPending || query.isError || products.length > 0) && (
        <section className="mt-5" aria-label={t("suggested")}>
          <h2 className="m-0 mb-2.5 text-base leading-snug font-semibold text-foreground">{t("suggested")}</h2>
          {query.isPending && (
            <div role="status" className={railClassName}>
              <span className="sr-only">{t("loading")}</span>
              {[0, 1, 2].map((index) => (
                <div key={index} aria-hidden="true" className={cn(cardWidth, "overflow-hidden rounded-lg border border-border")}>
                  <Skeleton className="aspect-[3/2] w-full rounded-none motion-reduce:animate-none" />
                  <div className="flex h-[5.25rem] flex-col justify-between p-2.5">
                    <Skeleton className="h-4 w-4/5 motion-reduce:animate-none" />
                    <Skeleton className="h-4 w-1/3 motion-reduce:animate-none" />
                  </div>
                </div>
              ))}
            </div>
          )}
          {query.isError && (
            <p role="status" className="text-sm text-muted-foreground">
              {t("loadError")}{" "}
              <button type="button" className="min-h-11 min-w-11 font-medium text-primary underline underline-offset-2"
                onClick={() => void query.refetch()}>{t("retry")}</button>
            </p>
          )}
          {products.length > 0 && (
            <ul className={railClassName} role="list">
              {products.map(product => {
                const name = formatStorefrontProductName(product.name, locale);
                const regular = product.variants[0].price;
                const savings = product.promotion?.savings ?? 0;
                const price = formatPrice(regular - savings, locale, currency);
                const from = product.variants.length > 1 && product.variants.at(-1)?.price !== regular;
                const percent = product.promotion?.percentage;
                return (
                  <li key={product.id} className={cardWidth}>
                    <button type="button" aria-label={t("quickViewFor", { product: name })}
                      className="flex h-full w-full cursor-pointer flex-col overflow-hidden rounded-lg border border-border bg-background text-left hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-primary"
                      onClick={event => { launcher.current = event.currentTarget; setSelected(product); }}>
                      <span className="relative block aspect-[3/2] w-full bg-[var(--pdp-stone)]">
                        {product.image && <Image src={product.image} alt="" fill sizes="(max-width: 450px) 42vw, 172px" className="object-contain mix-blend-multiply" />}
                        {product.promotion && (
                          <span className="absolute top-1.5 left-1.5 max-w-[calc(100%-0.75rem)] rounded-sm bg-background px-1.5 py-0.5 text-[10px] leading-tight font-semibold text-primary">
                            {percent === undefined ? deal("bogo") : percent === 100 ? t("gift") : t("addOnDiscount", { percent })}
                          </span>
                        )}
                      </span>
                      <span className="flex w-full flex-1 flex-col gap-1 p-2.5">
                        <span className="line-clamp-2 h-10 text-sm leading-5 font-medium wrap-anywhere min-[400px]:text-[0.9375rem]">{name}</span>
                        <span className="mt-auto flex flex-wrap items-baseline gap-x-1.5 text-sm leading-5 font-semibold tabular-nums text-primary min-[400px]:text-[0.9375rem]">
                          <span>{from ? t("fromPrice", { price }) : price}</span>
                          {savings > 0 && <del className="text-xs font-normal text-muted-foreground">{formatPrice(regular, locale, currency)}</del>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      {selected && (
        <ProductQuickView product={selected} currency={currency} focusReturn={launcher}
          onClose={() => setSelected(undefined)} onNavigate={onNavigate}
          onAdded={(id, name) => { setSelected(undefined); onAdded(id, name); }} />
      )}
    </>
  );
}
