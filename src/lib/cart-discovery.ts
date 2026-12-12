import { queryOptions } from "@tanstack/react-query";

export type CartDiscoveryVariant = {
  id: string;
  name: string;
  sku: string;
  price: number;
  imageUrl: string | null;
};

export type CartDiscoveryProduct = {
  id: string;
  name: string;
  slug: string;
  image?: string;
  variants: CartDiscoveryVariant[];
  promotion?: { offerId: string; savings: number; percentage?: number };
};

export type CartDiscovery = {
  suggested: CartDiscoveryProduct[];
};

export const cartDiscoveryQueryKey = ["cart-discovery"] as const;

export function cartDiscoveryQueryOptions(items: readonly { variantId: string; quantity: number }[]) {
  // The API ranks suggestions from the last product in the cart.
  const cart = items.map(({ variantId, quantity }) => ({ variantId, quantity }));

  return queryOptions({
    queryKey: [...cartDiscoveryQueryKey, cart] as const,
    queryFn: async ({ signal }): Promise<CartDiscovery> => {
      const response = await fetch("/api/cart/recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: cart }),
        signal,
      });
      if (!response.ok) throw new Error("Could not load cart recommendations");
      return response.json();
    },
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
}
