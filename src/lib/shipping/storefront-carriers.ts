import { queryOptions } from "@tanstack/react-query";
import { GRAB_CARRIER, isCarrierAvailableForProvince } from "./carrier-availability";
import type { CarrierOperatingSchedule, CarrierScheduleDay } from "./carrier-schedule";

export type ShippingCarrier = {
  id: string;
  name: string;
  serviceType: number;
  baseFee: number;
  quickOrderFee: number;
  estimatedDelivery?: string;
  operatingSchedule?: CarrierOperatingSchedule | null;
  isAvailableNow?: boolean;
  operatingHoursLabel?: string | null;
  nextOpenTime?: string | null;
  nextOpenDay?: CarrierScheduleDay | null;
  nextOpenIsToday?: boolean;
  nextOpenIsTomorrow?: boolean;
};

export function getVisibleShippingCarriers(carriers: ShippingCarrier[]) {
  return carriers.filter(({ id, isAvailableNow }) => id !== GRAB_CARRIER || isAvailableNow !== false);
}

export function getCheckoutCarriers(carriers: ShippingCarrier[], province: unknown) {
  return getVisibleShippingCarriers(carriers)
    .filter(({ id }) => isCarrierAvailableForProvince(id, province))
    .sort((a, b) => {
      const aOpen = a.isAvailableNow !== false;
      const bOpen = b.isAvailableNow !== false;
      if (aOpen !== bOpen) return Number(bOpen) - Number(aOpen);
      return Number(b.id === GRAB_CARRIER) - Number(a.id === GRAB_CARRIER);
    });
}

export const shippingCarriersQueryOptions = queryOptions({
  queryKey: ["shipping-carriers"],
  queryFn: async ({ signal }): Promise<ShippingCarrier[]> => {
    const response = await fetch("/api/shipping/carriers", { signal });
    if (!response.ok) throw new Error("Failed to load shipping carriers");
    const data = await response.json();
    return Array.isArray(data.carriers) ? data.carriers : [];
  },
  staleTime: 30_000,
  refetchOnWindowFocus: false,
});
