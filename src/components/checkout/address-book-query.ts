import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { Address, AddressPayload } from "./address-book-modal";

type AddressSaveInput =
  | { id: null; payload: AddressPayload }
  | { id: string; payload: Partial<AddressPayload> };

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

export async function saveAddress({ id, payload }: AddressSaveInput): Promise<Address> {
  const response = await fetch(id ? `/api/user/addresses/${encodeURIComponent(id)}` : "/api/user/addresses", {
    method: id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("Failed to save address");
  const result = await response.json();
  if (!result.data?.id) throw new Error("Failed to save address");
  return result.data;
}

export function updateSavedAddressCache(queryClient: QueryClient, savedAddress: Address) {
  queryClient.setQueryData<Address[]>(addressBookQueryOptions.queryKey, (old = []) => {
    const addresses = old.map((address) => {
      if (address.id === savedAddress.id) return savedAddress;
      return savedAddress.isDefault ? { ...address, isDefault: false } : address;
    });
    return old.some(({ id }) => id === savedAddress.id) ? addresses : [...addresses, savedAddress];
  });
}

export function checkoutLocationFromAddress(address: AddressPayload) {
  return {
    province: { location_id: address.provinceId, name: address.provinceName },
    district: { location_id: address.districtId, name: address.districtName },
    ward: { location_id: address.wardId, name: address.wardName },
  };
}
