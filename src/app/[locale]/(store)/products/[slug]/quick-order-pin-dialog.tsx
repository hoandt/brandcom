"use client";

import { useState } from "react";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import type { AddressPayload } from "@/components/checkout/address-book-modal";
import type { Location } from "@/components/checkout/address-cascader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GRAB_CARRIER, isCarrierAvailableForProvince } from "@/lib/shipping/carrier-availability";

const mapClassName = "relative h-[min(48dvh,320px)] w-full overflow-hidden rounded-lg";
const LocationMap = dynamic(
  () => import("@/components/checkout/location-map").then((module) => module.LocationMap),
  {
    ssr: false,
    loading: function MapLoading() {
      const t = useTranslations("Product.quickOrder");
      return <p role="status" className={`${mapClassName} m-0 grid place-items-center bg-muted text-xs text-muted-foreground`}>{t("loadingPinMap")}</p>;
    },
  },
);

export type DeliveryPin = { latitude: number; longitude: number };
type DeliveryArea = Pick<AddressPayload, "provinceId" | "provinceName" | "districtId" | "districtName" | "wardId" | "wardName">;
export type DeliveryPinUpdate = DeliveryPin & Partial<DeliveryArea>;
type ReverseLocation = { province?: Location; district?: Location; ward?: Location };

function matchedDeliveryArea({ province, district, ward }: ReverseLocation): DeliveryArea | undefined {
  if (!province?.location_id || !province.name || !ward?.location_id || !ward.name) return;
  const provinceId = String(province.location_id);
  const wardId = String(ward.location_id);
  if (provinceId === "0" || wardId === "0") return;

  const districtId = district && String(district.location_id);
  const carrierDistrict = districtId && districtId !== "0" && districtId !== provinceId ? district : undefined;
  return {
    provinceId,
    provinceName: province.name,
    districtId: String(carrierDistrict?.location_id ?? ward.parent_id ?? provinceId),
    districtName: carrierDistrict?.name ?? "",
    wardId,
    wardName: ward.name,
  };
}

export function QuickOrderPinDialog({ address, initialPin, forGrab, isSaving, saveFailed, onClose, onConfirm }: {
  address: AddressPayload;
  initialPin?: DeliveryPin;
  forGrab: boolean;
  isSaving: boolean;
  saveFailed: boolean;
  onClose: () => void;
  onConfirm: (update: DeliveryPinUpdate) => void;
}) {
  const t = useTranslations("Product.quickOrder");
  const checkout = useTranslations("Checkout");
  const [pin, setPin] = useState<DeliveryPin>();
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState(false);
  const areaLookup = useQuery({
    queryKey: ["quick-order-pin-area", pin?.latitude, pin?.longitude],
    queryFn: pin ? async ({ signal }) => {
      const query = new URLSearchParams({ lat: String(pin.latitude), lng: String(pin.longitude) });
      const response = await fetch(`/api/locations/reverse?${query}`, { signal });
      const result = await response.json() as { success?: boolean; data?: ReverseLocation };
      if (!response.ok || !result.success || !result.data) throw new Error("Delivery area not found");
      return result.data;
    } : skipToken,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const area = areaLookup.data && matchedDeliveryArea(areaLookup.data);
  const province = areaLookup.data?.province;
  const outsideGrab = forGrab && Boolean(province?.name) && !isCarrierAvailableForProvince(GRAB_CARRIER, province);
  const isResolvingArea = Boolean(pin) && areaLookup.isPending;
  const canConfirm = pin && !isLocating && !isResolvingArea && !outsideGrab && !isSaving;
  const areaLabel = [area?.wardName ?? address.wardName, area?.provinceName ?? address.provinceName].filter(Boolean).join(", ");

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !isSaving) onClose(); }}>
      <DialogContent
        portalClassName="relative z-[70]"
        className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto bg-white sm:max-w-lg"
        showCloseButton={!isSaving}
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="font-sans font-semibold text-primary">{initialPin ? checkout("deliveryPin") : t("grabPinTitle")}</DialogTitle>
          <p className="m-0 truncate text-xs font-medium" title={address.address}>{address.address}</p>
          <DialogDescription>{t("pinInstructions")}</DialogDescription>
        </DialogHeader>
        <div inert={isSaving || undefined}>
          <LocationMap
            autoLocate={false}
            initialLat={initialPin?.latitude}
            initialLng={initialPin?.longitude}
            className={mapClassName}
            onCurrentLocationLoadingChange={(loading) => {
              setIsLocating(loading);
              if (loading) setLocationError(false);
            }}
            onCurrentLocationError={() => setLocationError(true)}
            onLocationChange={(latitude, longitude, source) => {
              if (source !== "drag" && source !== "geolocation") return;
              if (!isSaving && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
                setPin({ latitude, longitude });
                setLocationError(false);
              }
            }}
          />
        </div>
        <div className="grid gap-1 text-xs">
          <p role="status" className="m-0 font-medium text-foreground">{isResolvingArea ? t("loadingPinArea") : areaLabel}</p>
          {outsideGrab && <p role="alert" className="m-0 text-destructive">{t("pinOutsideGrabArea")}</p>}
          {pin && !isResolvingArea && !area && !outsideGrab && <p role="status" className="m-0 text-muted-foreground">{t("pinAreaUnavailable")}</p>}
          {locationError && <p role="alert" className="m-0 text-destructive">{t("pinLocationError")}</p>}
          {saveFailed && <p role="alert" className="m-0 text-destructive">{t("pinSaveError")}</p>}
        </div>
        <Button type="button" className="min-h-11 w-full" disabled={!canConfirm} onClick={() => { if (canConfirm) onConfirm({ ...pin, ...area }); }}>
          {t(isSaving ? "savingPin" : initialPin ? "updatePin" : "confirmPin")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
