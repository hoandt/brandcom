export const storefrontSearchMinLength = 2;
export const storefrontSearchMaxLength = 100;

export type StorefrontSearchResult = {
  id: string;
  name: string;
  slug: string;
  variant?: { id: string; name: string; sku: string; inStock: boolean };
};
