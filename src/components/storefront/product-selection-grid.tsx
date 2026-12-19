"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ProductSelectionCard, type ProductGroup, type SelectionProduct } from "./product-selection-card";
import { StorefrontArrowLink } from "./storefront-arrow-link";

const cardImageSizes = "(min-width: 90rem) 165px, (min-width: 80rem) 12.5vw, (min-width: 64rem) 16.67vw, (min-width: 40rem) 25vw, 50vw";

export function ProductSelectionGrid({
  locale,
  products,
  unavailable = false,
}: {
  locale: string;
  products: SelectionProduct[];
  unavailable?: boolean;
}) {
  const t = useTranslations("Homepage.productSelection");
  const [filter, setFilter] = useState<"all" | ProductGroup>("all");
  const filters = [
    { id: "all", label: t("all") },
    { id: "ao-dan", label: t("bras") },
    { id: "mieng-dan-nguc", label: t("covers") },
  ] as const;
  const visibleProducts = filter === "all" ? products : products.filter((product) => product.groups.includes(filter));

  return (
    <section id="san-pham-auria" aria-labelledby="auria-products-title" className="storefront-container scroll-mt-6 py-6 sm:py-8">
      <h2 id="auria-products-title" className="m-0 text-2xl leading-tight text-[#472132] sm:text-3xl">
        {t("title")}
      </h2>
      <div role="group" aria-label={t("filterLabel")} className="mt-2 flex flex-wrap gap-x-5 border-b border-[#e3d9d5] sm:gap-x-6">
        {filters.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            aria-controls="auria-product-grid"
            onClick={() => setFilter(id)}
            className="min-h-10 border-b-2 border-transparent text-sm font-medium text-[#58464b] hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:border-primary aria-pressed:text-primary"
          >
            {label}
          </button>
        ))}
      </div>
      <div id="auria-product-grid" className="mt-3 sm:mt-4">
        {visibleProducts.length > 0 ? (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
            {visibleProducts.map((product) => (
              <ProductSelectionCard key={product.id} product={product} locale={locale} compact sizes={cardImageSizes} />
            ))}
          </ul>
        ) : (
          <p role="status" className="py-8 text-base text-[#58464b]">{t(unavailable ? "unavailable" : "empty")}</p>
        )}
      </div>

      <div className="mt-5 flex justify-center">
        <StorefrontArrowLink href={`/${locale}/collections/all`}>
          {t("viewAllProducts")}
        </StorefrontArrowLink>
      </div>
    </section>
  );
}
