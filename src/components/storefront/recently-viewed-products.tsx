"use client";

import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { parseRecentProducts, readRecentProductsCookie, subscribeToRecentProducts } from "@/lib/recent-products";
import { ProductSelectionCard, type SelectionProduct } from "./product-selection-card";

const emptyHistory = () => "";

export function RecentlyViewedProducts({ currentProductId }: { currentProductId: string }) {
  const locale = useLocale();
  const t = useTranslations("Product");
  const history = useSyncExternalStore(subscribeToRecentProducts, readRecentProductsCookie, emptyHistory);
  const ids = parseRecentProducts(history).filter(id => id !== currentProductId);
  const query = useQuery<{ products: SelectionProduct[] }>({
    queryKey: ["recently-viewed-products", locale, ids],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ current: currentProductId, locale });
      const response = await fetch(`/api/products/recently-viewed?${params}`, { signal });
      if (!response.ok) throw new Error(t("recentProductsError"));
      return response.json();
    },
    enabled: ids.length > 0,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  if (!ids.length || (query.isSuccess && !query.data.products.length)) return null;

  const grid = "m-0 grid grid-cols-2 gap-x-3 gap-y-4 p-0 sm:gap-x-4 lg:grid-cols-4";

  return (
    <section className="storefront-content border-t border-border py-4 sm:py-5" aria-labelledby="recent-products-title">
      <h2 id="recent-products-title" className="mt-0 mb-3 font-heading text-xl font-medium leading-tight sm:text-2xl">
        {t("recentProducts")}
      </h2>
      {query.isPending && (
        <div className={grid} aria-busy="true">
          <span role="status" className="sr-only">{t("recentProductsLoading")}</span>
          {ids.map(id => <div key={id} className="aspect-square rounded-xl bg-muted motion-safe:animate-pulse" />)}
        </div>
      )}
      {query.isError && (
        <p role="status" className="text-xs text-muted-foreground">
          {t("recentProductsError")}{" "}
          <button type="button" onClick={() => void query.refetch()} className="font-medium text-primary underline">{t("recentProductsRetry")}</button>
        </p>
      )}
      {query.data && !query.isError && (
        <ul className={grid}>
          {query.data.products.map(product => (
            <ProductSelectionCard key={product.id} product={product} locale={locale} compact />
          ))}
        </ul>
      )}
    </section>
  );
}
