export const RELATED_PRODUCTS_LIMIT = 4;
export const RELATED_PRODUCTS_TYPE = "product-related-products";

export function relatedProductsCode(productId: string) {
  return `${RELATED_PRODUCTS_TYPE}:${productId}`;
}
