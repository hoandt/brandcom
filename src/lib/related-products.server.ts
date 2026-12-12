import { z } from "zod";
import { productSelectionCardSelect } from "@/components/storefront/product-selection-data.server";
import { prisma } from "@/lib/prisma";
import { relatedProductsTag, storefrontProductCache } from "@/lib/storefront-product-cache";
import { RELATED_PRODUCTS_LIMIT, RELATED_PRODUCTS_TYPE, relatedProductsCode } from "./related-products";

export const relatedProductsSchema = z.object({
  productIds: z.array(z.string().trim().min(1)).max(RELATED_PRODUCTS_LIMIT)
    .refine(ids => ids.length === new Set(ids).size),
});

const inStock = { isActive: true, stock: { gt: 0 } };
const visible = { status: "ACTIVE", variants: { some: inStock } } as const;
const select = {
  ...productSelectionCardSelect,
  variants: { ...productSelectionCardSelect.variants, where: inStock },
};

export async function getCuratedRelatedIds(productId: string) {
  const component = await prisma.dynamicComponent.findUnique({
    where: { code: relatedProductsCode(productId), type: RELATED_PRODUCTS_TYPE, isActive: true },
    select: { content: true },
  });
  const parsed = relatedProductsSchema.safeParse(component?.content);
  return parsed.success ? parsed.data.productIds.filter(id => id !== productId) : [];
}

export async function getRelatedProducts(productId: string, categoryIds: string[], excludeIds: string[] = []) {
  const curatedIds = await getCuratedRelatedIds(productId);
  const curated = curatedIds.length ? await prisma.product.findMany({
    where: { ...visible, id: { in: curatedIds, notIn: excludeIds } },
    select,
  }) : [];
  const positions = new Map(curatedIds.map((id, index) => [id, index]));
  curated.sort((first, second) => (positions.get(first.id) ?? 0) - (positions.get(second.id) ?? 0));

  const remaining = RELATED_PRODUCTS_LIMIT - curated.length;
  if (!remaining || !categoryIds.length) return curated;

  const fallback = await prisma.product.findMany({
    where: {
      ...visible,
      id: { notIn: [productId, ...curatedIds, ...excludeIds] },
      categories: { some: { id: { in: categoryIds }, isActive: true } },
    },
    take: remaining,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select,
  });
  return [...curated, ...fallback];
}

export function getCachedRelatedProducts(productId: string, categoryIds: string[], productCacheSeconds: number) {
  const categories = [...new Set(categoryIds)].sort();
  // Recommendations contain stock and price previews. Use a shorter lifetime than catalog content.
  return storefrontProductCache(["related", productId, JSON.stringify(categories)], Math.min(productCacheSeconds, 30), async () => {
    const products = await getRelatedProducts(productId, categories);
    return products.map((product) => ({
      ...product,
      variants: product.variants.map((variant) => ({ ...variant, price: variant.price.toString() })),
    }));
  }, [relatedProductsTag(productId)]);
}
