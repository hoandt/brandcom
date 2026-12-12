import { revalidateTag, unstable_cache } from "next/cache";

export const STOREFRONT_PRODUCTS_TAG = "products";

export function relatedProductsTag(productId: string) {
  return `storefront-related-products:${productId}`;
}

export function invalidateStorefrontProductQueries() {
  revalidateTag(STOREFRONT_PRODUCTS_TAG);
}

// Cache only public, JSON-safe data. Admin edits invalidate the matching tags.
export function storefrontProductCache<T>(
  key: string[],
  ttlSeconds: number,
  load: () => Promise<T>,
  tags: string[] = [],
): Promise<T> {
  if (ttlSeconds <= 0) return load();
  return unstable_cache(load, ["storefront-product-data-v1", ...key, String(ttlSeconds)], {
    revalidate: ttlSeconds,
    tags: [STOREFRONT_PRODUCTS_TAG, ...tags],
  })();
}
