import { queryOptions } from "@tanstack/react-query";
import type { VoucherBenefit } from "./calculator";

export type CartVoucher = {
  id: string;
  code: string;
  benefit: VoucherBenefit;
  minimumCartSubtotal: number | null;
  endsAt: string;
  eligibleVariantIds?: string[];
  eligibleRewardVariantIds?: string[];
};

export function cartVouchersQueryOptions(variantIds: string[]) {
  const ids = [...new Set(variantIds)].sort();

  return queryOptions({
    queryKey: ["active-cart-vouchers", ids],
    queryFn: async ({ signal }): Promise<CartVoucher[]> => {
      const params = new URLSearchParams(ids.map((id) => ["cartVariantId", id]));
      const response = await fetch(`/api/vouchers/active?${params}`, { signal });
      const { vouchers } = await response.json();
      if (!response.ok || !Array.isArray(vouchers)) throw new Error("Failed to load cart vouchers");
      return vouchers;
    },
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: false,
  });
}
