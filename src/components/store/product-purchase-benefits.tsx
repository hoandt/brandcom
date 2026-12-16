"use client";

import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Check, ChevronRight, RotateCcw, ShieldCheck, Truck } from "lucide-react";
import type { Location } from "@/components/checkout/address-cascader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { PromotionSettings } from "@/lib/product-promotion";
import { GRAB_CARRIER } from "@/lib/shipping/carrier-availability";
import { getCheckoutCarriers, getVisibleShippingCarriers, shippingCarriersQueryOptions, type ShippingCarrier } from "@/lib/shipping/storefront-carriers";
import { cn } from "@/lib/utils";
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

function CarrierLogo({ logo }: { logo: typeof carrierLogos[number] }) {
  return (
    <span className="relative grid h-[1.125rem] w-10 shrink-0 place-items-center overflow-hidden">
      <Image
        src={logo.src}
        alt=""
        width={logo.width}
        height={logo.height}
        unoptimized
        className={logo.id === GRAB_CARRIER ? "absolute top-1/2 left-0 h-auto w-full -translate-y-1/2" : "h-auto w-full object-contain"}
      />
    </span>
  );
}

export function ProductPurchaseAssurances({ returnPolicy, onShowPolicy }: {
  returnPolicy?: string;
  onShowPolicy: () => void;
}) {
  const t = useTranslations("ProductOffer");

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-2 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <ShieldCheck className="size-3.5" aria-hidden="true" />
        {t("discreetPackaging")}
      </span>
      <span aria-hidden="true">·</span>
      <a href="#product-shipping" onClick={onShowPolicy} className="inline-flex min-h-8 items-center gap-1.5 underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
        <RotateCcw className="size-3.5" aria-hidden="true" />
        {t(!returnPolicy || /\b7\s+ngày\b/iu.test(returnPolicy) ? "sevenDayReturns" : "returnPolicy")}
      </a>
    </div>
  );
}

export function ProductDeliveryDetails({ express, open, onOpenChange, selectedCarrier, insideQuickOrder, freeShipping, carrierSelection }: {
  express?: PromotionSettings["expressShipping"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCarrier?: ShippingCarrier;
  insideQuickOrder?: boolean;
  freeShipping?: boolean;
  carrierSelection?: { options: ShippingCarrier[]; onSelect: (carrierId: string) => void };
}) {
  const t = useTranslations("ProductOffer.purchaseBenefits");
  const tOffer = useTranslations("ProductOffer");
  const tCheckout = useTranslations("Checkout");
  const tQuickOrder = useTranslations("Product.quickOrder");
  const formatter = useFormatter();
  const heading = useId();
  const [provinceId, setProvinceId] = useState("");
  const carriers = useQuery(shippingCarriersQueryOptions);
  const enabledCarriers = getVisibleShippingCarriers(carriers.data ?? []);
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
    enabled: open && !carrierSelection && enabledCarriers.length > 0,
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
  const eligibleCarriers = carrierSelection?.options ?? (selectedProvince ? getCheckoutCarriers(enabledCarriers, selectedProvince) : enabledCarriers);
  const primaryCarrier = selectedCarrier ?? eligibleCarriers.find(({ id }) => id === GRAB_CARRIER) ?? eligibleCarriers[0];
  const isGrab = primaryCarrier?.id === GRAB_CARRIER;
  const primaryLogo = carrierLogos.find(({ id }) => id === primaryCarrier?.id);
  const estimate = primaryCarrier?.estimatedDelivery;
  const deliveryTime = estimate ? localizeEstimate(estimate) : undefined;
  const deliveryBadge = primaryCarrier?.isAvailableNow === false
    ? tCheckout("shippingOutsideHours")
    : deliveryTime;
  const hasFreeShipping = insideQuickOrder && freeShipping && selectedCarrier && carriers.isSuccess;
  const deliveryAction = carrierSelection ? tCheckout("shippingCarrier") : t("chooseDeliveryArea");
  const shippingDays = express && express.days
    .slice().sort((a, b) => a - b)
    .map((day) => formatter.dateTime(new Date(Date.UTC(2024, 0, 7 + day)), { weekday: "short", timeZone: "UTC" }))
    .join(", ");
  if (!open && !carriers.isError && carriers.data?.length && enabledCarriers.length === 0) return null;

  return (
    <section aria-labelledby={heading} className="min-w-0 text-center" data-pdp-shipping-card>
      {insideQuickOrder
        ? <h3 id={heading} className="m-0 mb-1.5 text-left font-sans text-sm leading-tight font-semibold">{tQuickOrder("shipping")}</h3>
        : <h2 id={heading} className="sr-only">{t("deliveryInformation")}</h2>}
      <Dialog open={open} onOpenChange={handleDialogChange}>
        <DialogTrigger
          type="button"
          aria-label={!carrierSelection && selectedProvince ? `${deliveryAction} · ${selectedProvince.name}` : deliveryAction}
          aria-describedby={insideQuickOrder ? `${heading}-estimate${hasFreeShipping ? ` ${heading}-savings` : ""}` : undefined}
          className={cn(
            "inline-flex max-w-full items-center text-xs text-muted-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
            insideQuickOrder
              ? "min-h-11 w-full gap-2 rounded-[10px] border border-[#eae8e9] bg-[#f7f6f6] px-2.5 py-2 text-left hover:border-[#d4d0d2] hover:bg-[#f1f0f0]"
              : "min-h-8 gap-1.5 rounded-sm px-1",
          )}
          data-pdp-delivery-estimate
        >
          {!carriers.isError && primaryLogo ? (
            <CarrierLogo logo={primaryLogo} />
          ) : (
            <Truck className="size-3.5 shrink-0" strokeWidth={1.7} aria-hidden="true" />
          )}
          <span className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1", insideQuickOrder && "flex-1")}>
            {carriers.isPending ? (
              <span id={`${heading}-estimate`} role="status" className="min-w-0">
                <span className="sr-only">{t("loadingDelivery")}</span>
                <span aria-hidden="true" className="block h-3 w-28 max-w-full rounded-sm bg-muted motion-safe:animate-pulse" />
              </span>
            ) : carriers.isError ? (
              <span id={`${heading}-estimate`} role="status">{t("deliveryUnavailable")}</span>
            ) : primaryCarrier ? (
              <span id={`${heading}-estimate`} className={cn("min-w-0 gap-x-1.5", insideQuickOrder ? "grid flex-1 basis-24" : "flex flex-wrap justify-center")}>
                <strong className="font-semibold text-foreground">{isGrab ? t("grabExpressCity") : primaryCarrier.name}</strong>
                {deliveryBadge && <>{!insideQuickOrder && <span aria-hidden="true">·</span>}<span>{deliveryBadge}</span></>}
              </span>
            ) : (
              <span id={`${heading}-estimate`}>{t("noCarrier")}</span>
            )}
            {hasFreeShipping && (
              <span id={`${heading}-savings`} className="flex max-w-full items-center gap-1 rounded-md bg-[#f1f0f0] px-1.5 py-1 text-[10px] leading-tight font-semibold text-primary">
                <Truck className="size-3 shrink-0" aria-hidden="true" />
                {t("freeShipping")}
              </span>
            )}
          </span>
          <ChevronRight className={cn("size-3.5 shrink-0", insideQuickOrder && "ml-auto text-primary")} aria-hidden="true" />
        </DialogTrigger>
        <DialogContent className="max-h-[80dvh] overflow-y-auto p-5 sm:max-w-md">
          <DialogHeader className="pr-6">
            <DialogTitle className="m-0 font-sans text-lg font-semibold">{carrierSelection ? deliveryAction : t("deliveryInformation")}</DialogTitle>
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
                {!carrierSelection && (provinces.isError ? (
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
                ))}
                {eligibleCarriers.length ? (
                  <ul className="grid gap-2">
                    {eligibleCarriers.map((carrier) => {
                      const logo = carrierLogos.find(({ id }) => id === carrier.id);
                      const selected = carrier.id === selectedCarrier?.id;
                      const carrierDetails = (
                        <span className="block min-w-0">
                          <span className="flex items-center gap-2">
                            {logo && <CarrierLogo logo={logo} />}
                            <span className="font-medium">{carrier.id === GRAB_CARRIER ? t("grabExpress") : carrier.name}</span>
                          </span>
                          {carrier.id === GRAB_CARRIER && <span className="mt-1 block text-xs text-muted-foreground">{t("grabCoverage")}</span>}
                          {(carrier.estimatedDelivery || carrier.isAvailableNow === false) && (
                            <span className="mt-1 block text-xs text-muted-foreground">
                              {carrier.isAvailableNow === false ? tCheckout("shippingOutsideHours") : t("deliveryEstimate", { estimate: localizeEstimate(carrier.estimatedDelivery ?? "") })}
                            </span>
                          )}
                          {carrier.operatingHoursLabel && <span className="mt-1 block text-xs text-muted-foreground">{t("deliveryHours", { hours: carrier.operatingHoursLabel })}</span>}
                        </span>
                      );
                      return (
                        <li key={carrier.id}>
                          {carrierSelection ? (
                            <button
                              type="button"
                              aria-pressed={selected}
                              onClick={() => {
                                carrierSelection.onSelect(carrier.id);
                                onOpenChange(false);
                              }}
                              className={cn(
                                "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left hover:border-primary/55 focus-visible:outline-2 focus-visible:outline-primary",
                                selected ? "border-primary bg-[#FCF2F3]" : "border-[#E8D9D7]",
                              )}
                            >
                              {carrierDetails}
                              {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                            </button>
                          ) : (
                            <div className="rounded-lg border border-border px-3 py-2.5">{carrierDetails}</div>
                          )}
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
