"use client";

import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { LockKeyhole, MapPin, RotateCcw, Truck } from "lucide-react";
import type { Location } from "@/components/checkout/address-cascader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { PromotionSettings } from "@/lib/product-promotion";
import { GRAB_CARRIER } from "@/lib/shipping/carrier-availability";
import { getCheckoutCarriers, shippingCarriersQueryOptions } from "@/lib/shipping/storefront-carriers";
import type { VoucherBenefit } from "@/lib/voucher/calculator";
import { getBogoVariantIds, isBogoBenefit } from "@/lib/voucher/bogo";
import type { OverviewCoupon } from "./product-offers-overview";
import type { PromotionItem } from "./promotion-items-button";

type ActiveOffer = Omit<OverviewCoupon, "benefit"> & { id: string; benefit: VoucherBenefit };
export type ProductRewardOffer = Omit<ActiveOffer, "benefit"> & {
  benefit: Extract<VoucherBenefit, { type: "reward_percentage" }>;
};

export function usePromotionChoices(offerId: string, triggerId: string, enabled = true) {
  return useQuery<{ options: PromotionItem[] }>({
    queryKey: ["promotion-rewards", offerId, triggerId],
    queryFn: async ({ signal }) => {
      const url = `/api/vouchers/${encodeURIComponent(offerId)}/rewards?variantId=${encodeURIComponent(triggerId)}`;
      const response = await fetch(url, { signal });
      if (response.status === 404) return { options: [] };
      if (!response.ok) throw new Error("Could not load promotion options");
      return response.json();
    },
    enabled,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
}

export function useProductPurchaseOffers(productId: string, variantId?: string) {
  const offers = useQuery<{ vouchers: ActiveOffer[] }>({
    queryKey: ["active-product-vouchers", productId],
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/vouchers/active?productId=${encodeURIComponent(productId)}`, { signal });
      if (!response.ok) throw new Error("Failed to load offers");
      return response.json();
    },
    staleTime: 30_000,
    refetchInterval: ({ state }) => state.data?.vouchers.length ? 30_000 : false,
    refetchOnWindowFocus: false,
  });

  const now = Date.now();
  const activeOffers = (offers.isError ? [] : offers.data?.vouchers ?? []).filter(({ benefit, endsAt }) =>
    Date.parse(endsAt) > now
    && benefit
    && (benefit.type === "free_shipping" || benefit.type === "cheapest_free" || benefit.value > 0)
  );
  const paymentOffers = activeOffers.filter(({ benefit }) => benefit.scope === "payment");
  const coupons = activeOffers.filter((offer): offer is OverviewCoupon & { id: string } =>
    offer.benefit.scope === "cart" || offer.benefit.scope === "shipping");
  const multiBuyOffers = variantId ? activeOffers.filter(({ benefit }) => {
    if (!isBogoBenefit(benefit)) return false;
    const ids = getBogoVariantIds(benefit);
    return !ids || ids.includes(variantId);
  }) : [];
  const bogoOffer = multiBuyOffers.find(({ benefit }) => benefit.type === "cheapest_free");
  const rewardOffers = multiBuyOffers.filter((offer): offer is ProductRewardOffer => offer.benefit.type === "reward_percentage");
  return { offers, paymentOffers, coupons, bogoOffer, rewardOffers };
}

export function ProductExpressDeliveryPill({ area }: { area: string }) {
  const t = useTranslations("ProductOffer.purchaseBenefits");

  return (
    <span className="inline-flex w-fit max-w-full items-start gap-1.5 rounded-full border border-primary/15 bg-primary/5 px-2.5 py-1 text-xs leading-4 font-semibold text-primary" data-pdp-express-delivery>
      <Truck className="mt-px size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      <span className="min-w-0 break-words">{t("expressArea", { area })}</span>
    </span>
  );
}

const carrierLogos = [
  { id: GRAB_CARRIER, src: "/grab-logo.webp", width: 256, height: 256 },
  { id: "spx", src: "/spx-express-logo.svg", width: 75, height: 30 },
] as const;

function CarrierLogo({ logo, alt = "" }: { logo: typeof carrierLogos[number]; alt?: string }) {
  return (
    <span className="relative grid h-[1.125rem] w-10 shrink-0 place-items-center overflow-hidden">
      <Image
        src={logo.src}
        alt={alt}
        width={logo.width}
        height={logo.height}
        unoptimized
        className={logo.id === GRAB_CARRIER ? "absolute top-1/2 left-0 h-auto w-full -translate-y-1/2" : "h-auto w-full object-contain"}
      />
    </span>
  );
}

export function ProductDeliveryDetails({ express, returnPolicy, onShowPolicy, open, onOpenChange }: {
  express?: PromotionSettings["expressShipping"];
  returnPolicy?: string;
  onShowPolicy: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("ProductOffer.purchaseBenefits");
  const tOffer = useTranslations("ProductOffer");
  const tCheckout = useTranslations("Checkout");
  const formatter = useFormatter();
  const heading = useId();
  const [provinceId, setProvinceId] = useState("");
  const carriers = useQuery(shippingCarriersQueryOptions);
  const enabledCarriers = carriers.data ?? [];
  const provinces = useQuery({
    queryKey: ["shipping-provinces"],
    queryFn: async ({ signal }): Promise<Location[]> => {
      const response = await fetch("/api/locations?parent_id=-1", { signal });
      if (!response.ok) throw new Error("Could not load delivery areas");
      const result = await response.json();
      const locations = Array.isArray(result) ? result : result?.data;
      if (!Array.isArray(locations) || !locations.length) throw new Error("Delivery areas unavailable");
      return locations;
    },
    enabled: open && enabledCarriers.length > 0,
    staleTime: 60 * 60_000,
    refetchOnWindowFocus: false,
  });

  function handleDialogChange(open: boolean) {
    onOpenChange(open);
    if (open && carriers.isStale && !carriers.isFetching) void carriers.refetch();
  }

  function localizeEstimate(estimate: string) {
    return estimate === "1-3 business days" ? t("standardEstimate") : estimate;
  }

  const selectedProvince = provinces.data?.find(({ location_id }) => location_id === provinceId);
  const eligibleCarriers = selectedProvince ? getCheckoutCarriers(enabledCarriers, selectedProvince) : enabledCarriers;
  const grab = eligibleCarriers.find(({ id }) => id === GRAB_CARRIER);
  const primaryCarrier = grab ?? eligibleCarriers[0];
  const primaryLogo = carrierLogos.find(({ id }) => id === primaryCarrier?.id);
  const estimate = primaryCarrier?.estimatedDelivery;
  const deliveryTime = estimate ? localizeEstimate(estimate) : undefined;
  const deliveryBadge = primaryCarrier?.isAvailableNow === false
    ? tCheckout("shippingOutsideHours")
    : deliveryTime ?? (grab ? tCheckout("shippingInstant") : undefined);
  const deliveryArea = grab ? undefined : selectedProvince?.name;
  const shippingDays = express && express.days
    .slice().sort((a, b) => a - b)
    .map((day) => formatter.dateTime(new Date(Date.UTC(2024, 0, 7 + day)), { weekday: "short", timeZone: "UTC" }))
    .join(", ");
  const trustIcon = "size-3.5 shrink-0 text-muted-foreground";

  return (
    <section aria-labelledby={heading} className="min-w-0 rounded-lg border border-primary/15 bg-background p-3 lg:p-4" data-pdp-shipping-card>
      <h2 id={heading} className="sr-only">{t("deliveryInformation")}</h2>
      <Dialog open={open} onOpenChange={handleDialogChange}>
        <div className="flex items-center gap-2.5 lg:gap-3" data-pdp-delivery-estimate>
          {!carriers.isError && primaryLogo ? (
            <CarrierLogo logo={primaryLogo} alt={grab ? grab.name : ""} />
          ) : (
            <span className="grid w-10 shrink-0 place-items-center">
              <Truck className="size-4 text-muted-foreground" strokeWidth={1.7} aria-hidden="true" />
            </span>
          )}
          {carriers.isPending ? (
            <div role="status" className="min-w-0 flex-1">
              <span className="sr-only">{t("loadingDelivery")}</span>
              <Skeleton className="h-4 w-52 max-w-full" />
            </div>
          ) : carriers.isError ? (
            <p role="status" className="m-0 text-xs leading-snug text-muted-foreground">{t("deliveryUnavailable")}</p>
          ) : primaryCarrier ? (
            <div className="min-w-0 flex-1">
              <p className="m-0 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm leading-snug">
                <strong className="font-semibold">{grab ? t("grabExpressCity") : primaryCarrier.name}</strong>
                {deliveryBadge && (
                  <span className="rounded-md bg-muted px-2 py-1 text-xs leading-none font-medium text-foreground">
                    {deliveryBadge}
                  </span>
                )}
              </p>
              {deliveryArea && <p className="mt-1 mb-0 text-xs leading-snug text-muted-foreground">{deliveryArea}</p>}
            </div>
          ) : (
            <p className="m-0 text-xs leading-snug text-muted-foreground">{t("noCarrier")}</p>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-border pt-3 text-xs font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 py-1">
            <LockKeyhole className={trustIcon} strokeWidth={1.7} aria-hidden="true" />
            {tOffer("discreetPackaging")}
          </span>
          <a href="#product-shipping" onClick={onShowPolicy} className="inline-flex min-h-8 items-center gap-1.5 underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-primary">
            <RotateCcw className={trustIcon} strokeWidth={1.7} aria-hidden="true" />
            {tOffer(!returnPolicy || /\b7\s+ngày\b/iu.test(returnPolicy) ? "sevenDayReturns" : "returnPolicy")}
          </a>
          <DialogTrigger
            aria-label={selectedProvince ? `${t("chooseDeliveryArea")} · ${selectedProvince.name}` : t("chooseDeliveryArea")}
            className="inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-sm text-left font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <MapPin className={trustIcon} strokeWidth={1.7} aria-hidden="true" />
            <span className="min-w-0">{t("checkDeliveryArea")}</span>
          </DialogTrigger>
        </div>
        <DialogContent className="max-h-[80dvh] overflow-y-auto p-5 sm:max-w-md">
          <DialogHeader className="pr-6">
            <DialogTitle className="m-0 font-sans text-lg font-semibold">{t("deliveryInformation")}</DialogTitle>
            <DialogDescription>{tOffer("shippingAtCheckout")}</DialogDescription>
          </DialogHeader>
          {carriers.isPending && <p role="status" className="m-0 text-muted-foreground">{t("loadingDelivery")}</p>}
          {carriers.isError && (
            <div className="space-y-2">
              <p role="status" className="m-0 text-muted-foreground">{t("deliveryUnavailable")}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => void carriers.refetch()}>{t("retry")}</Button>
            </div>
          )}
          {!carriers.isPending && !carriers.isError && (
            enabledCarriers.length ? (
              <div className="grid gap-3">
                {provinces.isError ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p role="status" className="m-0 text-muted-foreground">{t("deliveryAreasUnavailable")}</p>
                    <Button type="button" variant="outline" size="xs" onClick={() => void provinces.refetch()}>{t("retry")}</Button>
                  </div>
                ) : (
                  <label className="grid gap-1.5 text-sm font-medium">
                    {t("deliveryProvince")}
                    <select
                      value={provinceId}
                      onChange={(event) => setProvinceId(event.target.value)}
                      disabled={provinces.isPending}
                      className="h-11 w-full rounded-lg border border-border bg-background px-2.5 text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:text-muted-foreground"
                    >
                      <option value="">{t(provinces.isPending ? "loadingDeliveryAreas" : "chooseDeliveryArea")}</option>
                      {provinces.data?.map(({ location_id, name }) => <option key={location_id} value={location_id}>{name}</option>)}
                    </select>
                  </label>
                )}
                {eligibleCarriers.length ? (
                  <ul className="grid gap-2">
                    {eligibleCarriers.map((carrier) => {
                      const logo = carrierLogos.find(({ id }) => id === carrier.id);
                      return (
                        <li key={carrier.id} className="rounded-lg border border-border px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            {logo && <CarrierLogo logo={logo} />}
                            <span className="font-medium">{carrier.id === GRAB_CARRIER ? t("grabExpress") : carrier.name}</span>
                          </div>
                          {carrier.id === GRAB_CARRIER && <p className="mt-1 mb-0 text-xs text-muted-foreground">{t("grabCoverage")}</p>}
                          {(carrier.estimatedDelivery || carrier.isAvailableNow === false) && (
                            <p className="mt-1 mb-0 text-xs text-muted-foreground">
                              {carrier.isAvailableNow === false ? tCheckout("shippingOutsideHours") : t("deliveryEstimate", { estimate: localizeEstimate(carrier.estimatedDelivery ?? "") })}
                            </p>
                          )}
                          {carrier.operatingHoursLabel && <p className="mt-1 mb-0 text-xs text-muted-foreground">{t("deliveryHours", { hours: carrier.operatingHoursLabel })}</p>}
                        </li>
                      );
                    })}
                  </ul>
                ) : <p role="status" className="m-0 text-muted-foreground">{tCheckout("shippingCarriersEmpty")}</p>}
              </div>
            ) : <p className="m-0 text-muted-foreground">{t("noCarrier")}</p>
          )}
          {express && (
            <div className="rounded-lg bg-muted px-3 py-2.5">
              <p className="m-0 font-medium">{t("expressArea", { area: express.area })}</p>
              <p className="mt-1 mb-0 text-xs text-muted-foreground">{t("expressCutoff", { time: express.cutoff, days: shippingDays ?? "" })}</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
