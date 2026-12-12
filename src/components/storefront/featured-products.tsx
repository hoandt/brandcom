import { getTranslations } from "next-intl/server";
import { getCategoryPath } from "@/lib/categories";
import { getDynamicComponentsByType, type FeaturedProductsComponent } from "@/lib/dynamic-components";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/lib/store-settings";
import { storefrontCache } from "@/lib/storefront-cache";
import { getBogoCardVariants } from "@/lib/voucher/public-offers.server";
import type { ProductGroup, SelectionProduct } from "./product-selection-card";
import { getProductSelectionCard, productSelectionCardSelect } from "./product-selection-data.server";
import { ProductSelectionGrid } from "./product-selection-grid";

const productGroups: ProductGroup[] = ["ao-dan", "mieng-dan-nguc"];
const newProductAge = 30 * 24 * 60 * 60 * 1000;

async function loadFeaturedProducts(cacheSeconds: number, config?: FeaturedProductsComponent) {
  const manual = config?.displayType === "manual";
  const ids = config?.productIds ?? [];
  if (manual && ids.length === 0) return [];

  const key = manual ? "products:homepage:cards:manual:" + ids.join(",") : "products:homepage:cards:latest";
  const products = await storefrontCache(key, cacheSeconds, () =>
    prisma.product.findMany({
      where: { status: "ACTIVE", ...(manual ? { id: { in: ids } } : {}) },
      take: manual ? ids.length : 4,
      orderBy: manual ? undefined : [{ createdAt: "desc" }, { id: "asc" }],
      select: {
        ...productSelectionCardSelect,
        createdAt: true,
        categories: { where: { isActive: true }, select: { id: true } },
      },
    }),
  );

  return manual ? [...products].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : products;
}

async function getBestseller(products: { id: string; variants: { id: string }[] }[], cacheSeconds: number) {
  const owners = new Map(products.flatMap((product) => product.variants.map(({ id }) => [id, product.id] as const)));
  const variantIds = Array.from(owners.keys()).sort();
  if (variantIds.length === 0) return;

  const sales = await storefrontCache("products:homepage:sales:" + variantIds.join(","), cacheSeconds, () =>
    prisma.orderItem.groupBy({
      by: ["variantId"],
      where: {
        variantId: { in: variantIds },
        order: { orderStatus: { in: ["DELIVERED", "COMPLETED"] } },
      },
      _sum: { quantity: true },
    }),
  );

  const totals = new Map<string, number>();
  for (const sale of sales) {
    const productId = owners.get(sale.variantId);
    if (productId) totals.set(productId, (totals.get(productId) ?? 0) + (sale._sum.quantity ?? 0));
  }
  return products.reduce<{ id?: string; units: number }>((best, { id }) => {
    const units = totals.get(id) ?? 0;
    return units > best.units ? { id, units } : best;
  }, { units: 0 }).id;
}

export async function FeaturedProducts({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "Homepage.productSelection" });

  try {
    const [settings, configs] = await Promise.all([
      getStoreSettings(),
      getDynamicComponentsByType<FeaturedProductsComponent>("featured-products", 300),
    ]);
    const selections = configs.length > 0
      ? configs.sort((a, b) => (a.data?.order ?? 0) - (b.data?.order ?? 0)).map(({ data }) => data)
      : [undefined];
    const [groups, lists, bogoVariants] = await Promise.all([
      storefrontCache("categories:homepage-product-groups", settings.categoryCacheSeconds, () =>
        prisma.category.findMany({
          where: { isActive: true },
          select: { id: true, slug: true, parentId: true },
        }),
      ),
      Promise.all(selections.map((config) => loadFeaturedProducts(settings.collectionCacheSeconds, config))),
      getBogoCardVariants(),
    ]);
    const uniqueProducts = Array.from(new Map(lists.flat().map((product) => [product.id, product])).values());
    const bestseller = await getBestseller(uniqueProducts, settings.collectionCacheSeconds).catch((error) => {
      console.error("[HOMEPAGE_BESTSELLER]", error);
      return undefined;
    });
    const newest = Date.now() - newProductAge;
    const currency = settings.currency || undefined;

    const products: SelectionProduct[] = uniqueProducts.map((product) => {
      const categoryPaths = product.categories.flatMap(({ id }) => getCategoryPath(groups, id));
      return getProductSelectionCard(product, t, {
        locale,
        currency,
        bogoVariants,
        badge: product.createdAt.getTime() >= newest ? "new" : product.id === bestseller ? "bestseller" : undefined,
        groups: productGroups.filter((slug) => categoryPaths.some((category) => category.slug === slug)),
      });
    });

    return <ProductSelectionGrid locale={locale} products={products} />;
  } catch (error) {
    console.error("[HOMEPAGE_PRODUCTS]", error);
    return <ProductSelectionGrid locale={locale} products={[]} unavailable />;
  }
}

export async function FeaturedProductsSkeleton() {
  const t = await getTranslations("Homepage.productSelection");

  return (
    <section id="san-pham-auria" aria-labelledby="auria-products-title" aria-busy="true" className="storefront-container scroll-mt-6 py-10 lg:py-14">
      <h2 id="auria-products-title" className="m-0 text-[2rem] leading-tight text-[#472132] lg:text-[2.75rem]">{t("title")}</h2>
      <span role="status" className="sr-only">{t("loading")}</span>
      <div aria-hidden="true" className="mt-3 h-11 border-b border-[#e3d9d5]" />
      <div aria-hidden="true" className="mt-6 grid grid-cols-2 gap-x-4 gap-y-7 sm:gap-x-6 lg:grid-cols-4 lg:gap-x-8">
        {[1, 2, 3, 4].map((index) => (
          <div key={index} className="motion-safe:animate-pulse">
            <div className="aspect-square rounded-md bg-[#fef2f2]" />
            <div className="mt-4 h-5 w-4/5 bg-[#f1e9e6] lg:mt-5" />
            <div className="mt-1.5 h-4 w-1/2 bg-[#f1e9e6]" />
            <div className="mt-3 h-5 w-1/3 bg-[#f1e9e6]" />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mt-8 flex h-11 items-center justify-center lg:mt-10">
        <div className="h-4 w-36 bg-[#f1e9e6]" />
      </div>
    </section>
  );
}
