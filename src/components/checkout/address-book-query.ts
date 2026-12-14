import { queryOptions } from "@tanstack/react-query";
import type { Address, AddressPayload } from "./address-book-modal";

export const addressBookQueryOptions = queryOptions({
  queryKey: ["user-addresses"],
  queryFn: async ({ signal }): Promise<Address[]> => {
    const response = await fetch("/api/user/addresses", { signal });
    if (!response.ok) {
      throw new Error(response.status === 401 ? "Unauthorized" : "Failed to load addresses");
    }
    const { data } = await response.json();
    return data;
  },
  retry: false,
  staleTime: 60_000,
  refetchOnWindowFocus: false,
});

export function checkoutLocationFromAddress(address: AddressPayload) {
  return {
    province: { location_id: address.provinceId, name: address.provinceName },
    district: { location_id: address.districtId, name: address.districtName },
    ward: { location_id: address.wardId, name: address.wardName },
  };
}
