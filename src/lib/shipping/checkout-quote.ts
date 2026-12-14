import type { CartItem } from "@/stores/cart-store";

type Location = { location_id?: string; name?: string };

type CheckoutQuoteInput = {
  location: { province?: Location; district?: Location; ward?: Location };
  address: string;
  items: CartItem[];
  recipient: { name: string; phone: string };
  carrier: string;
  isCod: boolean;
  subtotal: number;
};

type CheckoutQuote = {
  fee: number;
  serviceType?: number;
  parcel?: { weight: number; length: number; width: number; height: number };
};

export async function fetchCheckoutQuote(
  { location, address, items, recipient, carrier, isCod, subtotal }: CheckoutQuoteInput,
  fallbackFee: number,
  signal: AbortSignal,
): Promise<CheckoutQuote> {
  const response = await fetch("/api/shipping/calculate", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      location: {
        ...location,
        provinceId: location.province?.location_id,
        districtId: location.district?.location_id,
        wardId: location.ward?.location_id,
        detailAddress: address,
      },
      items,
      recipient,
      carrier,
      isCod,
      codAmount: subtotal,
    }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    return { fee: data.fallbackFee ?? fallbackFee };
  }

  const data = await response.json();
  return { fee: data.fee ?? fallbackFee, serviceType: data.serviceType, parcel: data.parcel };
}
