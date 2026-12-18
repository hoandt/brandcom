"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Suspense, useState, useEffect, useCallback, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { useCartStore } from "@/stores/cart-store";
import Image from "next/image";
import Link from "next/link";
import {
  Trash2,
  Banknote,
  ChevronRight,
  Ticket,
  MapPin,
  Package,
  Tag,
  Truck,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  QrCode,
  Zap,
  Check,
  LoaderCircle,
} from "lucide-react";
import { formatPrice, cn } from "@/lib/utils";
import { AddressBook } from "@/components/checkout/address-book";
import { addressBookQueryOptions, checkoutLocationFromAddress } from "@/components/checkout/address-book-query";
import {
  CheckoutSection as Section,
  CheckoutSectionHeader as SectionHeader,
  checkoutSectionIcon as sectionIcon,
  checkoutLayout,
  checkoutGrid,
} from "@/components/checkout/checkout-layout";
import { CheckoutVietQrOrder } from "@/components/checkout/checkout-vietqr-order";
import type { Address, QuickAddressEdit } from "@/components/checkout/address-book-modal";
import { StaticLocationMap } from "@/components/checkout/static-location-map";
import { VoucherPickerDialog } from "@/components/checkout/voucher-picker-dialog";
import { ZaloLoginDialog } from "@/components/auth/zalo-login-dialog";
import { productActivityQueryOptions } from "@/components/storefront/product-urgency";
import { getAuriaRepricedProductSlug } from "@/lib/auria-product-offers";
import { getCheckoutCarriers, shippingCarriersQueryOptions } from "@/lib/shipping/storefront-carriers";
import { fetchCheckoutQuote } from "@/lib/shipping/checkout-quote";
import { GRAB_CARRIER } from "@/lib/shipping/carrier-availability";
import { cartVouchersQueryOptions } from "@/lib/voucher/cart-vouchers";
import { getBestBogoDiscount, getBogoReward } from "@/lib/voucher/bogo";
import { getAutomaticPaymentDiscount } from "@/lib/voucher/payment-discount";
import { getAutomaticShippingDiscount, isInstantShipping } from "@/lib/voucher/shipping-discount";
import { bankCheckoutCookie, bankCheckoutReceiptSchema, checkoutPaymentPath, vietQrCheckoutKeyStorage } from "@/lib/vietqr-checkout-navigation";

const checkoutSchema = z.object({
  customerName: z.string().min(1, "Name is required"),
  customerPhone: z.string().min(1, "Phone is required"),
  customerEmail: z.string().email("Invalid email").optional().or(z.literal("")),
  address: z.string().min(1, "Address is required"),
  location: z.object(
    {
      province: z.any().optional(),
      district: z.any().optional(),
      ward: z.any().optional(),
    },
    { required_error: "Location is required" }
  ),
  paymentMethod: z.string().min(1, "Payment method is required"),
});

type CheckoutFormValues = z.infer<typeof checkoutSchema>;
type PlacedOrder = { orderId: string; orderNumber: string; resumed?: boolean };

const quantityButton = "grid size-7 place-items-center rounded-full text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

function CheckoutItemPrice({ amount, locale, currency }: { amount: number; locale: string; currency?: string }) {
  const resolvedCurrency = currency || (locale === "vi" ? "VND" : "USD");
  const parts = new Intl.NumberFormat(locale === "vi" ? "vi-VN" : locale === "th" ? "th-TH" : "en-US", {
    style: "currency",
    currency: resolvedCurrency,
  }).formatToParts(amount);

  return (
    <span className="inline-flex items-baseline text-[17px] leading-none font-bold tracking-tight text-primary tabular-nums">
      {parts.map((part, index) =>
        part.type === "currency" ? (
          <span
            key={index}
            className={cn("text-xs font-medium text-muted-foreground/80", index === 0 ? "mr-0.5" : "ml-0.5")}
          >
            {part.value}
          </span>
        ) : part.type === "literal" && !part.value.trim() ? null : (
          <span key={index}>{part.value}</span>
        ),
      )}
    </span>
  );
}

const optionLogoTile = "grid h-9 w-12 shrink-0 place-items-center overflow-hidden rounded-[8px] border border-border/70 bg-white px-1.5";
const optionIconTile = "grid h-9 w-12 shrink-0 place-items-center rounded-[8px] border border-border/60 bg-accent text-accent-foreground";

function renderCarrierLogo(carrierId: string, isInstant: boolean) {
  const normalized = carrierId.trim().toLowerCase();
  if (normalized === GRAB_CARRIER) {
    return (
      <span className={optionLogoTile} aria-hidden="true">
        <Image
          src="/grab-logo.webp"
          alt=""
          width={256}
          height={256}
          unoptimized
          className="h-7 w-full object-contain"
        />
      </span>
    );
  }
  if (normalized === "spx" || normalized.includes("spx")) {
    return (
      <span className={optionLogoTile} aria-hidden="true">
        <Image
          src="/spx-express-logo.svg"
          alt=""
          width={75}
          height={30}
          unoptimized
          className="h-4 w-full object-contain"
        />
      </span>
    );
  }
  const FallbackIcon = isInstant ? Zap : Truck;
  return (
    <span className={optionIconTile} aria-hidden="true">
      <FallbackIcon className="size-4" />
    </span>
  );
}

function CheckoutOption({ icon: Icon, leading, selected, disabled = false, onClick, children, detail }: {
  icon?: React.ElementType;
  leading?: React.ReactNode;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  detail?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-[10px] border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:gap-3 sm:px-3.5",
        disabled
          ? "cursor-not-allowed border-border/60 bg-muted/45 opacity-70"
          : selected
            ? "border-primary/35 bg-accent/70"
            : "border-border/80 bg-card hover:bg-muted/65"
      )}
    >
      <span aria-hidden="true" className={cn(
        "grid size-4 shrink-0 place-items-center rounded-full border bg-card",
        disabled ? "border-muted-foreground/35" : selected ? "border-primary" : "border-muted-foreground/55"
      )}>
        {selected && !disabled && <span className="size-2 rounded-full bg-primary" />}
      </span>
      {leading ?? (Icon ? <span className={sectionIcon}><Icon className="size-4" aria-hidden="true" /></span> : null)}
      <span className="min-w-0 flex-1">{children}</span>
      {detail}
    </button>
  );
}

function CheckoutSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="min-h-screen bg-muted/65">
      <div className={checkoutLayout}>
        <div aria-hidden="true" className={checkoutGrid}>
          <div className="grid gap-4">
            {[136, 120, 166, 166].map((height, index) => (
              <Section key={index}>
                <div className="space-y-4 p-4 motion-safe:animate-pulse sm:p-5" style={{ minHeight: height }}>
                  <div className="h-5 w-40 rounded-full bg-muted" />
                  <div className="h-9 w-full rounded-[10px] bg-muted/70" />
                </div>
              </Section>
            ))}
          </div>
          <Section>
            <div className="space-y-5 p-5 motion-safe:animate-pulse">
              <div className="h-5 w-36 rounded-full bg-muted" />
              <div className="h-14 rounded-[10px] bg-muted/70" />
              <div className="h-12 rounded-[10px] bg-accent" />
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  const t = useTranslations("Checkout");
  return <Suspense fallback={<CheckoutSkeleton label={t("loading")} />}><CheckoutEntry /></Suspense>;
}

function CheckoutEntry() {
  const locale = useLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const requestedOrder = searchParams.get("paymentOrder");
  const paymentOrder = requestedOrder && /^[A-Za-z0-9_-]{1,128}$/.test(requestedOrder) ? requestedOrder : null;
  // Recover orders from older checkout tabs that submitted a bank handoff.
  useEffect(() => {
    function recoverBankCheckout() {
      if (document.visibilityState !== "visible") return;
      const cookie = document.cookie.split("; ").find((entry) => entry.startsWith(`${bankCheckoutCookie}=`));
      if (!cookie) return;

      try {
        const receipt = bankCheckoutReceiptSchema.safeParse(JSON.parse(decodeURIComponent(cookie.slice(bankCheckoutCookie.length + 1))));
        if (!receipt.success) return;
        const { checkoutKey, orderId } = receipt.data;
        let currentKey: string | null = null;
        try {
          currentKey = sessionStorage.getItem(vietQrCheckoutKeyStorage);
        } catch {
          // Match the pending submission or saved order when storage is disabled.
        }
        if (paymentOrder ? orderId !== paymentOrder : checkoutKey !== currentKey) return;
        document.cookie = `${bankCheckoutCookie}=; Max-Age=0; Path=/${locale}/checkout`;
        if (currentKey === checkoutKey) {
          try {
            sessionStorage.removeItem(vietQrCheckoutKeyStorage);
          } catch {
            // The payment page can still load the saved order.
          }
        }
        useCartStore.getState().clearCart();
        void queryClient.invalidateQueries({ queryKey: ["orders"], refetchType: "none" });

        if (!paymentOrder) router.replace(checkoutPaymentPath(locale, orderId));
      } catch {
        // The saved order is still available when the browser blocks storage.
      }
    }

    recoverBankCheckout();
    window.addEventListener("pageshow", recoverBankCheckout);
    document.addEventListener("visibilitychange", recoverBankCheckout);
    return () => {
      window.removeEventListener("pageshow", recoverBankCheckout);
      document.removeEventListener("visibilitychange", recoverBankCheckout);
    };
  }, [locale, paymentOrder, queryClient, router]);

  if (paymentOrder) {
    return <CheckoutVietQrOrder key={paymentOrder} id={paymentOrder} resumed={searchParams.get("resumed") === "1"} />;
  }

  return <CheckoutForm bankCheckoutError={searchParams.get("bankCheckoutError")} />;
}

function CheckoutForm({ bankCheckoutError }: { bankCheckoutError: string | null }) {
  const t = useTranslations("Checkout");
  const cartT = useTranslations("ProductOffer");
  const dealsT = useTranslations("Promotions");
  const zaloT = useTranslations("ZaloLogin");
  const locale = useLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [isMounted, setIsMounted] = useState(false);
  const [vietQrCheckoutKey, setVietQrCheckoutKey] = useState("");
  const [appliedCoupons, setAppliedCoupons] = useState<
    {
      code: string;
      type: string;
      value: number;
      discountAmount: number;
      shippingDiscountAmount: number;
      canCombine: boolean;
    }[]
  >([]);
  const [carrierChoice, setCarrierChoice] = useState<{ id: string; provinceKey: string }>();
  const [isVoucherDialogOpen, setIsVoucherDialogOpen] = useState(false);
  const [isAddressBookOpen, setIsAddressBookOpen] = useState(false);
  const [quickAddressEdit, setQuickAddressEdit] = useState<QuickAddressEdit | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [isZaloLoginOpen, setIsZaloLoginOpen] = useState(false);
  const [hasPromptedZaloLogin, setHasPromptedZaloLogin] = useState(false);
  const [bundlePricesUpdated, setBundlePricesUpdated] = useState(false);
  const [showSlowOrderMessage, setShowSlowOrderMessage] = useState(false);
  const checkoutSubmitted = useRef(false);
  const orderCartCleared = useRef(false);
  const orderNavigationStarted = useRef(false);

  const {
    data: savedAddresses = [],
    isLoading: isLoadingAddresses,
    isError: isAddressQueryError,
    error: addressQueryError,
    refetch: refetchAddresses,
  } = useQuery(addressBookQueryOptions);
  const isAddressUnauthorized =
    isAddressQueryError &&
    addressQueryError instanceof Error &&
    addressQueryError.message === "Unauthorized";
  const { data: storeSettingsData } = useQuery<{
    settings: {
      storeName: string;
      currency: string;
      fallbackShippingFee: number;
    };
  }>({
    queryKey: ["checkout-store-settings"],
    queryFn: async () => {
      const response = await fetch("/api/settings?fresh=1", { cache: "no-store" });
      if (!response.ok) throw new Error("Failed to load store settings");
      return response.json();
    },
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const currency = storeSettingsData?.settings.currency;
  const fallbackShippingFee = storeSettingsData?.settings.fallbackShippingFee ?? 30000;

  const {
    data: shippingCarriers = [],
    isLoading: isLoadingCarriers,
    isError: isCarrierError,
    refetch: refetchCarriers,
  } = useQuery(shippingCarriersQueryOptions);

  const cartItems = useCartStore((s) => s.items);
  const clearCart = useCartStore((s) => s.clearCart);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);
  const syncPrices = useCartStore((s) => s.syncPrices);
  const bundleSlugs = Array.from(new Set(cartItems.map(getAuriaRepricedProductSlug).filter((slug) => slug !== undefined)));
  const bundleQueries = bundleSlugs.map((slug) => productActivityQueryOptions(slug));
  const { bundlePrices, isPending, isError, isFetching } = useQueries({
    queries: isMounted ? bundleQueries : [],
    combine: (results) => ({
      bundlePrices: Object.assign({}, ...results.map((result) => result.data?.prices)) as Record<string, number>,
      isPending: results.some((result) => result.isPending),
      isError: results.some((result) => result.isError),
      isFetching: results.some((result) => result.isFetching),
    }),
  });
  const hasStaleBundlePrice = cartItems.some((item) =>
    bundlePrices[item.variantId] !== undefined && bundlePrices[item.variantId] !== item.price);
  const isCheckingBundlePrices = isPending || hasStaleBundlePrice;
  const refreshBundlePrices = () => Promise.all(bundleQueries.map(({ queryKey }) =>
    queryClient.invalidateQueries({ queryKey, exact: true })));

  useEffect(() => {
    if (!isMounted || !hasStaleBundlePrice) return;
    syncPrices(bundlePrices);
    setBundlePricesUpdated(true);
  }, [bundlePrices, hasStaleBundlePrice, isMounted, syncPrices]);

  useEffect(() => {
    setIsMounted(true);
    const randomBytes = crypto.getRandomValues(new Uint8Array(16));
    let checkoutKey = Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    try {
      const savedKey = sessionStorage.getItem(vietQrCheckoutKeyStorage);
      if (savedKey && /^[a-f0-9]{32}$/.test(savedKey)) checkoutKey = savedKey;
      sessionStorage.setItem(vietQrCheckoutKeyStorage, checkoutKey);
    } catch {
      // Checkout remains usable when the browser blocks session storage.
    }
    setVietQrCheckoutKey(checkoutKey);
  }, []);

  useEffect(() => {
    if (
      locale === "vi" &&
      isAddressUnauthorized &&
      !hasPromptedZaloLogin
    ) {
      setIsZaloLoginOpen(true);
      setHasPromptedZaloLogin(true);
    }
  }, [hasPromptedZaloLogin, isAddressUnauthorized, locale]);

  const handleIncrement = (id: string, qty: number) => updateQuantity(id, qty + 1);
  const handleDecrement = (id: string, qty: number) => {
    if (qty <= 1) removeItem(id);
    else updateQuantity(id, qty - 1);
  };

  const { register, handleSubmit, setValue, watch, formState: { errors, isValid } } =
    useForm<CheckoutFormValues>({
      resolver: zodResolver(checkoutSchema),
      mode: "onChange",
      defaultValues: { paymentMethod: "VNPAY" },
    });

  const locationWatch = watch("location");
  const addressWatch = watch("address");
  const customerNameWatch = watch("customerName");
  const customerPhoneWatch = watch("customerPhone");
  const provinceKey = locationWatch?.province?.location_id || locationWatch?.province?.name || "";
  const checkoutCarriers = getCheckoutCarriers(shippingCarriers, locationWatch?.province);
  const availableCheckoutCarriers = checkoutCarriers.filter((carrier) => carrier.isAvailableNow !== false);
  const preferredCarrierId = carrierChoice && carrierChoice.provinceKey === provinceKey ? carrierChoice.id : undefined;
  const selectedCarrierSettings = availableCheckoutCarriers.find(({ id }) => id === preferredCarrierId) ?? availableCheckoutCarriers[0];
  const selectedCarrier = selectedCarrierSettings?.id ?? "";
  const canCalculateShipping = Boolean(
    locationWatch?.province && locationWatch?.ward &&
    cartItems.length > 0 && selectedCarrier
  );

  const currentPaymentMethod = watch("paymentMethod") || "VNPAY";
  const isCod = currentPaymentMethod === "Cash on Delivery" || currentPaymentMethod === "COD";
  const subtotal = cartItems.reduce((acc, item) => acc + item.price * item.quantity, 0);

  const districtKey = locationWatch?.district?.location_id || locationWatch?.district?.name || "";
  const wardKey = locationWatch?.ward?.location_id || locationWatch?.ward?.name || "";
  const totalCartQuantity = cartItems.reduce((acc, item) => acc + item.quantity, 0);

  const { data: shippingQueryResult, isLoading: isCalculatingShipping } = useQuery({
    queryKey: ["shipping-fee", selectedCarrier, provinceKey, districtKey, wardKey, totalCartQuantity, isCod, subtotal],
    queryFn: async ({ signal }) => {
      if (!canCalculateShipping) {
        return { fee: 0 };
      }

      return fetchCheckoutQuote({
        location: locationWatch,
        address: addressWatch,
        items: cartItems,
        recipient: { name: customerNameWatch, phone: customerPhoneWatch },
        carrier: selectedCarrier,
        isCod,
        subtotal,
      }, selectedCarrierSettings?.baseFee ?? fallbackShippingFee, signal);
    },
    enabled: canCalculateShipping,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });

  const cartItemCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);

  const dynamicShippingFee = shippingQueryResult?.fee;
  const baseShippingFee = dynamicShippingFee ?? selectedCarrierSettings?.baseFee ?? fallbackShippingFee;

  const cartOffersOptions = cartVouchersQueryOptions(cartItems.map(({ variantId }) => variantId));
  const paymentOffersQuery = useQuery({
    ...cartOffersOptions,
    enabled: isMounted && cartItems.length > 0,
  });

  const paymentOffers = paymentOffersQuery.isError ? [] : paymentOffersQuery.data ?? [];
  const { discount: bogoDiscount, offer: appliedBogo } = getBestBogoDiscount(paymentOffers, cartItems, subtotal);

  let currentShippingFee = baseShippingFee;
  let cartDiscount = bogoDiscount;
  const isSelectedCarrierInstant = isInstantShipping({
    carrier: selectedCarrier,
    serviceType: selectedCarrierSettings?.serviceType,
  });

  const appliedCouponsWithDetails = appliedCoupons
    .filter((coupon) => !(isSelectedCarrierInstant && coupon.type === "FREE_SHIPPING"))
    .map((coupon) => {
      let effectiveDiscount = 0;
      if (coupon.type === "FREE_SHIPPING") {
        effectiveDiscount = currentShippingFee;
        currentShippingFee = 0;
      } else if (coupon.type === "SHIPPING_FIXED") {
        const targetDisc = coupon.shippingDiscountAmount > 0 ? coupon.shippingDiscountAmount : (coupon.value || 0);
        effectiveDiscount = Math.min(currentShippingFee, targetDisc);
        currentShippingFee = Math.max(0, currentShippingFee - effectiveDiscount);
      } else {
        const targetDisc = coupon.discountAmount > 0 ? coupon.discountAmount : (coupon.value || 0);
        effectiveDiscount = Math.min(subtotal - cartDiscount, targetDisc);
        cartDiscount += effectiveDiscount;
      }
      return {
        ...coupon,
        effectiveDiscount,
      };
    });

  const automaticShipping = getAutomaticShippingDiscount(paymentOffers, {
    subtotal,
    shippingFee: currentShippingFee,
    carrier: selectedCarrier,
    serviceType: selectedCarrierSettings?.serviceType,
    isInstant: isSelectedCarrierInstant,
  });
  if (automaticShipping.discount > 0) {
    currentShippingFee = Math.max(0, currentShippingFee - automaticShipping.discount);
  }

  const shippingFee = currentShippingFee;
  const discount = cartDiscount;

  const remainingSubtotal = subtotal - discount;
  const vietQrDiscount = getAutomaticPaymentDiscount(paymentOffers, { method: "online", subtotal, remainingSubtotal });
  const codDiscount = getAutomaticPaymentDiscount(paymentOffers, { method: "cod", subtotal, remainingSubtotal });
  const paymentMethodDiscount = isCod ? codDiscount : vietQrDiscount;

  const totalDiscount = discount + paymentMethodDiscount;
  let totalAmount = subtotal + shippingFee - totalDiscount;
  if (totalAmount < 0) totalAmount = 0;

  const totalSavings = totalDiscount + Math.max(0, baseShippingFee - shippingFee);

  const removeCoupon = (code: string) =>
    setAppliedCoupons((prev) => prev.filter((c) => c.code !== code));



  const handleSelectAddress = useCallback(
    (address: Address | null) => {
      if (!address) {
        setSelectedAddressId(null);
        setValue("customerName", "", { shouldValidate: true });
        setValue("customerPhone", "", { shouldValidate: true });
        setValue("address", "", { shouldValidate: true });
        setValue("location", {}, { shouldValidate: true });
        return;
      }
      setSelectedAddressId(address.id);
      setValue("customerName", address.name, { shouldValidate: true });
      setValue("customerPhone", address.phone, { shouldValidate: true });
      setValue("address", address.address, { shouldValidate: true });
      setValue("location", checkoutLocationFromAddress(address), { shouldValidate: true });
    },
    [setValue]
  );

  function checkoutPayload(data: CheckoutFormValues) {
    return {
      ...data,
      subtotal,
      shippingFee: baseShippingFee,
      totalAmount,
      vietQrCheckoutKey: data.paymentMethod === "VNPAY" ? vietQrCheckoutKey || undefined : undefined,
      resumePendingVietQr: data.paymentMethod === "VNPAY",
      items: cartItems,
      couponCodes: appliedCouponsWithDetails.map((coupon) => coupon.code),
      expectedBogoDiscount: bogoDiscount,
      shippingCarrier: selectedCarrier,
      shippingParams: {
        carrier: selectedCarrier,
        serviceType: shippingQueryResult?.serviceType ?? selectedCarrierSettings?.serviceType ?? 1,
        parcel: shippingQueryResult?.parcel || { weight: 200, length: 10, width: 10, height: 10 },
        location: data.location,
        recipient: { name: data.customerName, phone: data.customerPhone },
        address: data.address,
        paymentMethod: data.paymentMethod,
        isCod: data.paymentMethod === "Cash on Delivery",
        codAmount: totalAmount,
      },
    };
  }

  const mutation = useMutation({
    mutationFn: async (data: CheckoutFormValues): Promise<PlacedOrder> => {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(checkoutPayload(data)),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        if (response.status === 409 && failure?.code === "BUNDLE_PRICE_CHANGED") {
          if (failure.prices) {
            syncPrices(failure.prices);
            for (const { queryKey } of bundleQueries) {
              queryClient.setQueryData(queryKey, (previous) => {
                if (!previous) return previous;
                const prices = Object.fromEntries(
                  Object.entries(previous.prices).map(([id, price]) => [id, failure.prices[id] ?? price]),
                );
                return { ...previous, prices };
              });
            }
          }
          setBundlePricesUpdated(true);
          void refreshBundlePrices();
          throw new Error(t("bundlePricesUpdated"));
        }
        if (failure?.code === "BOGO_OFFER_CHANGED") {
          await queryClient.invalidateQueries({ queryKey: cartOffersOptions.queryKey, exact: true });
          throw new Error(dealsT("offerChanged"));
        }
        if (failure?.code === "SHIPPING_CARRIER_UNAVAILABLE" || failure?.code === "SHIPPING_RATE_CHANGED") {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: shippingCarriersQueryOptions.queryKey }),
            queryClient.invalidateQueries({ queryKey: ["shipping-fee", selectedCarrier] }),
          ]);
          throw new Error(t(failure.code === "SHIPPING_RATE_CHANGED" ? "shippingRateChanged" : "shippingCarrierUnavailable"));
        }
        throw new Error(t("errorOrder"));
      }
      return response.json();
    },
    onError: () => {
      checkoutSubmitted.current = false;
    },
  });

  const { data: placedOrder } = mutation;
  const isPlacingOrder = mutation.isPending;
  const orderHref = placedOrder && (mutation.variables?.paymentMethod === "VNPAY"
    ? checkoutPaymentPath(locale, placedOrder.orderId, placedOrder.resumed)
    : `/${locale}/account/orders/${encodeURIComponent(placedOrder.orderId)}`);

  useEffect(() => {
    if (!isPlacingOrder) return;
    const timer = window.setTimeout(() => setShowSlowOrderMessage(true), 2500);
    return () => window.clearTimeout(timer);
  }, [isPlacingOrder]);

  useEffect(() => {
    if (!placedOrder || orderCartCleared.current) return;
    orderCartCleared.current = true;
    try {
      sessionStorage.removeItem(vietQrCheckoutKeyStorage);
    } catch {
      // Storage access is optional.
    }
    clearCart();
    void queryClient.invalidateQueries({ queryKey: ["orders"], refetchType: "none" });
  }, [clearCart, placedOrder, queryClient]);

  useEffect(() => {
    if (!orderHref || orderNavigationStarted.current) return;
    orderNavigationStarted.current = true;
    router.replace(orderHref);
  }, [orderHref, router]);

  const paymentOptions = [
    {
      id: "cod",
      value: "Cash on Delivery",
      label: t("cod"),
      discount: codDiscount,
      subtitle: t("codDescription"),
      leading: (
        <span className={optionIconTile} aria-hidden="true">
          <Banknote className="size-5" />
        </span>
      ),
      detail: undefined as React.ReactNode,
    },
    {
      id: "vnpay",
      value: "VNPAY",
      label: t("qrBankTransfer"),
      discount: vietQrDiscount,
      subtitle: undefined as string | undefined,
      leading: (
        <span className={optionIconTile} aria-hidden="true">
          <QrCode className="size-5" />
        </span>
      ),
      detail: (
        <span className="flex shrink-0 items-center gap-1.5">
          <Image
            src="/vietqr-logo.png"
            alt="VietQR"
            width={52}
            height={18}
            unoptimized
            className="h-3.5 w-auto object-contain"
          />
          <Image
            src="/napas-logo.webp"
            alt="NAPAS"
            width={56}
            height={15}
            unoptimized
            className="h-3 w-auto object-contain opacity-85"
          />
        </span>
      ),
    },
  ];

  const onSubmit = (data: CheckoutFormValues) => {
    if (checkoutSubmitted.current || cartItems.length === 0 || isCheckingBundlePrices || !selectedCarrier ||
      isCalculatingShipping || paymentOffersQuery.isPending || (data.paymentMethod === "VNPAY" && !vietQrCheckoutKey)) return;
    checkoutSubmitted.current = true;
    setShowSlowOrderMessage(false);
    mutation.mutate(data);
  };

  if (!isMounted) {
    return <CheckoutSkeleton label={t("loading")} />;
  }

  if (placedOrder && orderHref) {
    return (
      <div className="grid min-h-[65vh] place-items-center bg-muted/65 p-4">
        <Section className="w-full max-w-sm rounded-2xl p-6 text-center">
          <div role="status">
            <div className="mx-auto mb-3 grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary">
              <Check className="size-5" aria-hidden="true" />
            </div>
            <h1 className="m-0 font-sans text-xl font-semibold tracking-normal">{t(placedOrder.resumed ? "orderResumed" : "orderPlaced")}</h1>
            <p className="mt-1 break-words text-sm text-muted-foreground">
              {t("orderConfirmationNumber", { number: placedOrder.orderNumber })}
            </p>
          </div>
          <Button className="mt-5 w-full rounded-lg" render={<Link href={orderHref} prefetch={false} />}>
            {t("viewPlacedOrder")}
          </Button>
        </Section>
      </div>
    );
  }

  if (cartItems.length === 0) {
    return (
      <div className="grid min-h-[65vh] place-items-center bg-muted/65 p-4">
        <Section className="w-full max-w-sm p-6 text-center">
          <div className={cn(sectionIcon, "mx-auto mb-4 size-11")}><Package className="size-5" aria-hidden="true" /></div>
          <h1 className="m-0 font-sans text-xl font-semibold tracking-normal">{t("emptyBag")}</h1>
          <p className="mt-2 mb-5 text-sm text-muted-foreground">
            {locale === "vi" ? "Vui lòng thêm sản phẩm vào giỏ hàng để thanh toán." : "Please add some products to your cart to checkout."}
          </p>
          <Button
            className="w-full rounded-[10px] font-semibold tracking-normal shadow-none hover:shadow-none"
            onClick={() => router.push(`/${locale}`)}
          >
            {t("returnToStore")}
          </Button>
        </Section>
      </div>
    );
  }

  const hasAddress = Boolean(watch("customerName") && watch("customerPhone") && watch("address"));
  const selectedAddress = savedAddresses.find(({ id }) => id === selectedAddressId);
  const addressError = errors.customerName || errors.customerPhone || errors.address || errors.location;
  const needsDeliveryAddress =
    !isLoadingAddresses &&
    !isAddressUnauthorized &&
    savedAddresses.length === 0;

  const handleAuthenticationRequired = () => {
    if (locale === "vi") {
      setIsZaloLoginOpen(true);
      return;
    }

    router.push(`/${locale}/login?redirectTo=/${locale}/checkout`);
  };

  const handleAddressAction = () => {
    if (isAddressUnauthorized) {
      handleAuthenticationRequired();
      return;
    }

    setIsAddressBookOpen(true);
  };

  const handleQuickAddressEdit = (address: Address, startExpanded = false) => {
    setQuickAddressEdit({ address, startExpanded });
    setIsAddressBookOpen(true);
  };

  const startCheckout = () => {
    if (isAddressUnauthorized) {
      handleAuthenticationRequired();
      return;
    }

    if (needsDeliveryAddress) {
      setIsAddressBookOpen(true);
      return;
    }

    void handleSubmit(onSubmit)();
  };

  const checkoutActionLabel = isPlacingOrder
    ? t("processing")
    : isLoadingAddresses
    ? locale === "vi"
      ? "Đang tải địa chỉ…"
      : "Loading addresses…"
    : isAddressUnauthorized
      ? locale === "vi"
        ? zaloT("checkoutAction")
        : zaloT("emailLogin")
      : needsDeliveryAddress
        ? locale === "vi"
          ? "Chọn địa chỉ giao hàng"
          : "Choose delivery address"
        : t("placeOrder");

  const isCheckoutActionDisabled =
    isPlacingOrder ||
    isCheckingBundlePrices ||
    isLoadingAddresses ||
    isLoadingCarriers ||
    isCarrierError ||
    (!isAddressUnauthorized && !needsDeliveryAddress && (
      !isValid || !selectedCarrier || isCalculatingShipping || paymentOffersQuery.isPending || (!isCod && !vietQrCheckoutKey)
    ));

  const checkoutAction = (
    <Button
      type="button"
      onClick={startCheckout}
      className={cn(
        "min-h-12 w-full gap-2 rounded-[10px] px-4 font-semibold tracking-normal shadow-none hover:shadow-none",
        isPlacingOrder && "disabled:opacity-90",
      )}
      disabled={isCheckoutActionDisabled}
      aria-busy={isPlacingOrder}
    >
      {isPlacingOrder && <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />}
      {checkoutActionLabel}
    </Button>
  );

  const bankCheckoutErrors = {
    BUNDLE_PRICE_CHANGED: t("bundlePricesUpdated"),
    BOGO_OFFER_CHANGED: dealsT("offerChanged"),
    SHIPPING_RATE_CHANGED: t("shippingRateChanged"),
    SHIPPING_CARRIER_UNAVAILABLE: t("shippingCarrierUnavailable"),
  };
  const orderError = mutation.error?.message ?? (bankCheckoutError && (
    Object.hasOwn(bankCheckoutErrors, bankCheckoutError)
      ? bankCheckoutErrors[bankCheckoutError as keyof typeof bankCheckoutErrors]
      : t("errorOrder")
  ));
  const checkoutFeedback = isPlacingOrder ? (
    <p role="status" className="min-h-4 text-center text-xs leading-4 text-muted-foreground">
      {showSlowOrderMessage ? t("orderTakingLonger") : <span className="sr-only">{t("processing")}</span>}
    </p>
  ) : orderError ? (
    <p role="alert" className="text-center text-xs text-destructive">{orderError}</p>
  ) : null;

  return (
    <div className={cn(
      "min-h-screen bg-muted/75 pb-[calc(9rem+env(safe-area-inset-bottom))] lg:pb-8",
      checkoutFeedback && "pb-[calc(11rem+env(safe-area-inset-bottom))]",
    )}>
      <form onSubmit={handleSubmit(onSubmit)}>
        {bundleSlugs.length > 0 && (isError || bundlePricesUpdated) && (
          <div role="status" className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 text-sm text-primary">
            <span>{t(isError ? "bundlePricesError" : "bundlePricesUpdated")}</span>
            {isError && (
              <Button type="button" variant="outline" onClick={() => void refreshBundlePrices()} disabled={isFetching}>
                {t("retryBundlePrices")}
              </Button>
            )}
          </div>
        )}
        {/* Hidden inputs */}
        <input type="hidden" {...register("customerName")} />
        <input type="hidden" {...register("customerPhone")} />
        <input type="hidden" {...register("address")} />

        {/* Address book (headless) */}
        {!isAddressUnauthorized && (
          <AddressBook
            onSelectAddress={handleSelectAddress}
            selectedAddressId={selectedAddressId}
            open={isAddressBookOpen}
            onOpenChange={(open) => {
              setIsAddressBookOpen(open);
              if (!open) setQuickAddressEdit(null);
            }}
            quickEdit={quickAddressEdit}
            hasSelection={hasAddress}
            hideTrigger={true}
          />
        )}

        <div className={checkoutLayout}>
          <div className={checkoutGrid}>
            <div className="grid min-w-0 gap-5">

              {/* Step 1: Address */}
              <div>
                <SectionHeader
                  label={locale === "vi" ? "Địa chỉ giao hàng" : "Shipping address"}
                  action={hasAddress && !isLoadingAddresses ? (
                    <button
                      type="button"
                      onClick={handleAddressAction}
                      className="text-xs font-medium text-primary transition-opacity hover:underline"
                    >
                      {locale === "vi" ? "Thay đổi" : "Change"}
                    </button>
                  ) : undefined}
                />
                {isLoadingAddresses ? (
                  <Section>
                    <div className="space-y-2 p-4 motion-safe:animate-pulse sm:p-5">
                      <div className="h-3.5 w-32 bg-muted/60 rounded-full" />
                      <div className="h-3 w-52 bg-muted/40 rounded-full" />
                    </div>
                  </Section>
                ) : (
                  <Section
                    className={cn(
                      hasAddress && selectedAddress?.latitude != null && selectedAddress.longitude != null &&
                        "grid sm:grid-cols-[minmax(0,1fr)_15rem] md:grid-cols-[minmax(0,1fr)_16.5rem]",
                    )}
                  >
                    <button
                      type="button"
                      onClick={handleAddressAction}
                      className={cn(
                        "flex h-full w-full items-center gap-2.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:px-5 sm:py-4",
                        addressError && !hasAddress && "ring-1 ring-inset ring-destructive/40"
                      )}
                    >
                      <span className={sectionIcon}><MapPin className="size-4" aria-hidden="true" /></span>
                      <div className="flex-1 min-w-0">
                        {hasAddress ? (
                          <>
                            <div className="mb-0.5 flex flex-wrap items-baseline gap-x-2">
                              <span className="text-sm font-semibold capitalize text-foreground">{watch("customerName")}</span>
                              <span className="text-xs text-muted-foreground">
                                {watch("customerPhone")?.startsWith("0") ? `(+84) ${watch("customerPhone").slice(1)}` : watch("customerPhone")}
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
                              {Array.from(
                                new Set(
                                  [
                                    watch("address"),
                                    watch("location")?.ward?.name,
                                    watch("location")?.district?.name,
                                    watch("location")?.province?.name,
                                  ]
                                    .map((part) => part?.trim())
                                    .filter(Boolean)
                                )
                              ).join(", ")}
                            </p>
                          </>
                        ) : isAddressUnauthorized ? (
                          <p className="text-sm font-semibold text-primary">
                            {zaloT("addressPrompt")}
                          </p>
                        ) : (
                          <p className={cn("text-sm font-semibold", addressError ? "text-destructive" : "text-muted-foreground")}>
                            {locale === "vi" ? "Thêm địa chỉ giao hàng" : "Add an address"}
                          </p>
                        )}
                      </div>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                    {hasAddress && selectedAddress && (
                      selectedAddress.latitude != null && selectedAddress.longitude != null ? (
                        <div
                          role="region"
                          aria-label={t("deliveryPin")}
                          className="relative h-32 w-full overflow-hidden border-t border-border/60 sm:h-full sm:min-h-[120px] sm:border-t-0 sm:border-l"
                        >
                          <StaticLocationMap
                            lat={selectedAddress.latitude}
                            lng={selectedAddress.longitude}
                            locale={locale}
                            alt={t("deliveryPin")}
                            width={360}
                            height={180}
                            className="relative h-full w-full overflow-hidden rounded-none"
                          />
                          <div className="absolute top-2 right-2 z-30 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleQuickAddressEdit(selectedAddress)}
                              className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-white/95 px-2.5 text-xs font-semibold text-primary shadow-sm backdrop-blur-xs transition-colors hover:border-primary/40 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            >
                              <Pencil className="size-3" aria-hidden="true" />
                              {t("quickEditAddress")}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickAddressEdit(selectedAddress, true)}
                              aria-label={t("expandMap")}
                              className="inline-flex size-7 items-center justify-center rounded-full border border-border bg-white/95 text-foreground shadow-sm backdrop-blur-xs transition-colors hover:border-primary/40 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:hidden"
                            >
                              <Maximize2 className="size-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="px-4 pb-3.5 sm:px-5">
                          <button
                            type="button"
                            onClick={() => handleQuickAddressEdit(selectedAddress)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary/25 bg-primary/[0.06] px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                            {t("quickEditAddress")}
                          </button>
                        </div>
                      )
                    )}
                  </Section>
                )}
              </div>

              <div>
                <SectionHeader
                  label={
                    locale === "vi"
                      ? `Xem lại sản phẩm (${cartItemCount} sp)`
                      : `Review items (${cartItemCount} ${cartItemCount === 1 ? "item" : "items"})`
                  }
                />
                <Section>
                  <ul className="divide-y divide-border/50 px-3.5 sm:px-4">
                    {cartItems.map((item) => {
                      const productHref = item.productSlug ? `/${locale}/products/${item.productSlug}` : "#";
                      const sku = item.sku?.trim();
                      const hasMeta = Boolean(item.variantName || sku);
                      return (
                        <li key={item.variantId} className="flex items-start gap-3 py-3 sm:items-center">
                          <Link href={productHref} className="shrink-0">
                            <div className="relative size-[60px] overflow-hidden rounded-[6px] border border-border/60 bg-muted/60">
                              {item.image && <Image src={item.image} alt={item.productName} fill sizes="60px" className="object-cover" />}
                            </div>
                          </Link>
                          <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                            <div className="min-w-0 flex-1">
                              <Link
                                href={productHref}
                                className="block w-fit max-w-full rounded-sm text-[15px] leading-[1.3] font-semibold text-foreground/85 transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                              >
                                <span className="line-clamp-2">{item.productName}</span>
                              </Link>
                              {hasMeta && (
                                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground/75">
                                  {item.variantName && (
                                    <span className="inline-flex max-w-full items-center truncate rounded-[4px] bg-muted px-1.5 py-0.5 text-[11px] leading-tight font-medium text-foreground/70">
                                      {item.variantName}
                                    </span>
                                  )}
                                  {item.variantName && sku && (
                                    <span aria-hidden="true" className="text-muted-foreground/45">·</span>
                                  )}
                                  {sku && (
                                    <span className="truncate text-[11.5px] leading-tight text-muted-foreground/75 tabular-nums">
                                      SKU {sku}
                                    </span>
                                  )}
                                </div>
                              )}
                              <div className="mt-2 hidden flex-wrap items-baseline gap-x-2 tabular-nums sm:flex">
                                <CheckoutItemPrice amount={item.price * item.quantity} locale={locale} currency={currency} />
                                {item.quantity > 1 && (
                                  <span className="text-[11px] text-muted-foreground/75">
                                    {item.quantity} × {formatPrice(item.price, locale, currency)}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2 sm:shrink-0 sm:justify-end sm:gap-2.5">
                              <div className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums sm:hidden">
                                <CheckoutItemPrice amount={item.price * item.quantity} locale={locale} currency={currency} />
                                {item.quantity > 1 && (
                                  <span className="text-[11px] text-muted-foreground/75">
                                    {item.quantity} × {formatPrice(item.price, locale, currency)}
                                  </span>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
                                <div role="group" aria-label={cartT("quantity")} className="inline-flex shrink-0 items-center rounded-full border border-border bg-card p-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleDecrement(item.variantId, item.quantity)}
                                    aria-label={cartT("decreaseQuantity")}
                                    className={quantityButton}
                                  >
                                    <Minus className="size-3" aria-hidden="true" />
                                  </button>
                                  <span className="min-w-5 text-center text-xs font-semibold tabular-nums">{item.quantity}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleIncrement(item.variantId, item.quantity)}
                                    aria-label={cartT("increaseQuantity")}
                                    className={quantityButton}
                                  >
                                    <Plus className="size-3" aria-hidden="true" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeItem(item.variantId)}
                                  aria-label={cartT("removeCartItem", { item: item.productName })}
                                  className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground/55 transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </Section>
              </div>

              <div>
                <SectionHeader label={t("shippingCarrier")} />
                <Section>
                  <div role="group" aria-label={t("shippingCarrier")} className="space-y-2 p-3 sm:p-3.5">
                  {isLoadingCarriers ? (
                    <div className="h-16 rounded-[10px] bg-muted/70 motion-safe:animate-pulse" />
                  ) : isCarrierError ? (
                    <p role="status" className="rounded-[10px] bg-destructive/5 p-3 text-xs font-medium text-destructive">
                      {t("shippingCarriersError")}{" "}
                      <button type="button" onClick={() => void refetchCarriers()} className="underline underline-offset-2">{t("retryBundlePrices")}</button>
                    </p>
                  ) : checkoutCarriers.length === 0 ? (
                    <p role="status" className="rounded-[10px] bg-muted/65 p-3 text-sm text-muted-foreground">
                      {t(provinceKey ? "shippingCarriersEmpty" : "shippingChooseProvince")}
                    </p>
                  ) : checkoutCarriers.map((carrier) => {
                    const isUnavailable = carrier.isAvailableNow === false;
                    const isActive = !isUnavailable && selectedCarrier === carrier.id;
                    const isInstant = isInstantShipping({ carrier: carrier.id, serviceType: carrier.serviceType });
                    const service = t(isInstant ? "shippingInstant" : carrier.serviceType === 3 ? "shippingEconomy" : "shippingStandard");
                    const estimate = carrier.estimatedDelivery === "1-3 business days" ? t("shippingStandardEstimate") : carrier.estimatedDelivery;
                    const fee = isActive ? baseShippingFee : carrier.baseFee;
                    const carrierAutoShipping = getAutomaticShippingDiscount(paymentOffers, {
                      subtotal,
                      shippingFee: fee,
                      carrier: carrier.id,
                      serviceType: carrier.serviceType,
                      isInstant,
                    });
                    const effectiveCarrierFee = Math.max(0, fee - carrierAutoShipping.discount);
                    const nextOpenLabel = isUnavailable && carrier.nextOpenTime
                      ? carrier.nextOpenIsToday
                        ? t("shippingOpensToday", { time: carrier.nextOpenTime })
                        : carrier.nextOpenIsTomorrow
                          ? t("shippingOpensTomorrow", { time: carrier.nextOpenTime })
                          : t("shippingOpensDay", {
                              day: t(`shippingDayShort.${carrier.nextOpenDay ?? 1}`),
                              time: carrier.nextOpenTime,
                            })
                      : null;

                    return (
                      <CheckoutOption
                        key={carrier.id}
                        leading={renderCarrierLogo(carrier.id, isInstant)}
                        selected={isActive}
                        disabled={isUnavailable}
                        onClick={() => {
                          if (!isUnavailable) setCarrierChoice({ id: carrier.id, provinceKey });
                        }}
                        detail={
                          <span className="shrink-0 text-right text-xs font-semibold whitespace-nowrap tabular-nums sm:text-sm">
                            {isUnavailable ? (
                              <span className="text-muted-foreground">—</span>
                            ) : isActive && isCalculatingShipping ? (
                              <span role="status" aria-label={t("shippingCalculating")} className="inline-block size-3 animate-spin rounded-full border-2 border-primary border-r-transparent" />
                            ) : effectiveCarrierFee === 0 ? (
                              <span className="inline-flex items-baseline gap-1.5">
                                {fee > 0 && (
                                  <del className="text-[11px] font-normal text-muted-foreground/70">{formatPrice(fee, locale, currency)}</del>
                                )}
                                <span className="text-primary">{t("free")}</span>
                              </span>
                            ) : carrierAutoShipping.discount > 0 ? (
                              <span className="inline-flex items-baseline gap-1.5">
                                <del className="text-[11px] font-normal text-muted-foreground/70">{formatPrice(fee, locale, currency)}</del>
                                <span className="text-primary">{formatPrice(effectiveCarrierFee, locale, currency)}</span>
                              </span>
                            ) : (
                              formatPrice(fee, locale, currency)
                            )}
                          </span>
                        }
                      >
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className={cn("text-sm font-semibold", isUnavailable ? "text-muted-foreground" : "text-foreground")}>{carrier.name}</span>
                          {isUnavailable ? (
                            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] leading-tight font-medium text-muted-foreground">{t("shippingOutsideHours")}</span>
                          ) : carrier.id === GRAB_CARRIER && (
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] leading-tight font-medium text-primary">{t("shippingRecommended")}</span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                          {isUnavailable
                            ? [carrier.operatingHoursLabel, nextOpenLabel].filter(Boolean).join(" · ") || t("shippingOutsideHours")
                            : [service, estimate, carrier.operatingHoursLabel].filter(Boolean).join(" · ")}
                        </span>
                      </CheckoutOption>
                    );
                  })}
                  </div>
                </Section>
              </div>

              <div>
                <SectionHeader label={t("paymentMethod")} />
                <Section aria-label={t("paymentMethod")}>
                  <div role="group" aria-label={t("paymentMethod")} className="space-y-2 p-3 sm:p-3.5">
                  {paymentOptions.map((option) => (
                    <div key={option.id}>
                      <CheckoutOption
                        leading={option.leading}
                        detail={option.detail}
                        selected={currentPaymentMethod === option.value}
                        onClick={() => setValue("paymentMethod", option.value, { shouldValidate: true, shouldDirty: true })}
                      >
                        <span className="block text-sm leading-snug font-semibold text-foreground">
                          {option.label}
                        </span>
                        {option.discount > 0 ? (
                          <span className="mt-0.5 block text-xs leading-snug font-medium text-primary">
                            {t("paymentOptionSavings", { amount: formatPrice(option.discount, locale, currency) })}
                          </span>
                        ) : option.subtitle ? (
                          <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{option.subtitle}</span>
                        ) : null}
                      </CheckoutOption>
                    </div>
                  ))}
                  {paymentOffersQuery.isLoading && <p role="status" className="m-0 px-1 text-xs text-muted-foreground">{t("loadingPaymentOffers")}</p>}
                  {paymentOffersQuery.isError && (
                    <p role="status" className="m-0 px-1 text-xs text-muted-foreground">
                      {t("paymentOffersUnavailable")}{" "}
                      <button type="button" onClick={() => void paymentOffersQuery.refetch()} className="font-medium text-primary underline underline-offset-2">{t("retryBundlePrices")}</button>
                    </p>
                  )}
                  </div>
                  <input type="hidden" value={currentPaymentMethod} {...register("paymentMethod")} />
                </Section>
              </div>
            </div>

            <div className="min-w-0 lg:sticky lg:top-24">
              <SectionHeader label={locale === "vi" ? "Tóm tắt đơn hàng" : "Order summary"} />
              <Section className="min-w-0">
                <div className="grid gap-4 p-4 sm:p-5">
                  <dl className="space-y-2.5 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">{t("itemsTotal")}</dt>
                    <dd className="shrink-0 font-medium tabular-nums">{formatPrice(subtotal, locale, currency)}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">
                      {locale === "vi" ? "Phí vận chuyển" : "Shipping"}
                      {selectedCarrierSettings && ` (${selectedCarrierSettings.name})`}
                    </dt>
                    <dd className="shrink-0 font-medium tabular-nums">
                      {isCalculatingShipping ? (
                        <span role="status" aria-label={t("shippingCalculating")} className="inline-block size-3 animate-spin rounded-full border-2 border-primary border-r-transparent" />
                      ) : !selectedCarrierSettings ? (
                        <span className="text-xs text-muted-foreground">{locale === "vi" ? "Chưa tính" : "Not calculated"}</span>
                      ) : baseShippingFee === 0 ? (
                        <span className="text-primary">{t("free")}</span>
                      ) : automaticShipping.discount > 0 && shippingFee === 0 ? (
                        <span className="inline-flex items-baseline gap-1.5">
                          <del className="text-xs font-normal text-muted-foreground/70">{formatPrice(baseShippingFee, locale, currency)}</del>
                          <span className="text-primary">{t("free")}</span>
                        </span>
                      ) : automaticShipping.discount > 0 ? (
                        <span className="inline-flex items-baseline gap-1.5">
                          <del className="text-xs font-normal text-muted-foreground/70">{formatPrice(baseShippingFee, locale, currency)}</del>
                          <span className="text-primary">{formatPrice(shippingFee, locale, currency)}</span>
                        </span>
                      ) : (
                        formatPrice(baseShippingFee, locale, currency)
                      )}
                    </dd>
                  </div>
                  {bogoDiscount > 0 && (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-muted-foreground">{getBogoReward(appliedBogo?.benefit) ? dealsT("rewardDiscount") : dealsT("bogo")}</dt>
                      <dd className="shrink-0 font-medium text-primary tabular-nums">−{formatPrice(bogoDiscount, locale, currency)}</dd>
                    </div>
                  )}
                  {appliedCouponsWithDetails.map((coupon) => (
                    <div key={coupon.code} className="flex items-baseline justify-between gap-3">
                      <dt className="flex items-center gap-1.5 text-muted-foreground">
                        <span>{locale === "vi" ? `Giảm giá voucher (${coupon.code})` : `Voucher discount (${coupon.code})`}</span>
                        <button
                          type="button"
                          onClick={() => removeCoupon(coupon.code)}
                          className="grid size-6 shrink-0 place-items-center rounded-full transition-colors hover:bg-destructive/5 hover:text-destructive"
                          aria-label={`${t("remove")} ${coupon.code}`}
                        >
                          ×
                        </button>
                      </dt>
                      <dd className="shrink-0 font-medium text-primary tabular-nums">−{formatPrice(coupon.effectiveDiscount, locale, currency)}</dd>
                    </div>
                  ))}
                  {paymentMethodDiscount > 0 && (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-muted-foreground">{t(isCod ? "codDiscount" : "vietQrDiscount")}</dt>
                      <dd className="shrink-0 font-medium text-primary tabular-nums">−{formatPrice(paymentMethodDiscount, locale, currency)}</dd>
                    </div>
                  )}
                </dl>

                <button
                  type="button"
                  onClick={() => setIsVoucherDialogOpen(true)}
                  className="flex w-full items-center gap-2.5 rounded-[10px] border border-border/75 bg-muted/45 p-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <span className={sectionIcon}><Ticket className="size-4" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-foreground">
                      {locale === "vi" ? "Voucher & Ưu đãi" : "Deals & Vouchers"}
                    </span>
                    {(appliedCouponsWithDetails.length > 0 || automaticShipping.discount > 0 || bogoDiscount > 0) && (
                      <span className="mt-1 flex flex-wrap gap-1">
                        {bogoDiscount > 0 && (
                          <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                            <Tag className="size-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {getBogoReward(appliedBogo?.benefit) ? dealsT("rewardDiscount") : dealsT("bogo")}
                            </span>
                          </span>
                        )}
                        {automaticShipping.discount > 0 && (
                          <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                            <Truck className="size-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {automaticShipping.benefit?.type === "free_shipping"
                                ? t("freeShippingAutoPill")
                                : automaticShipping.benefit?.type === "flat_rate"
                                  ? automaticShipping.benefit.carrier?.toLowerCase() === GRAB_CARRIER
                                    ? t("grabFlatShippingAutoPill", { amount: formatPrice(automaticShipping.benefit.value, locale, currency) })
                                    : t("flatShippingAutoPill", { amount: formatPrice(automaticShipping.benefit.value, locale, currency) })
                                  : t("shippingDiscount")}
                            </span>
                          </span>
                        )}
                        {appliedCouponsWithDetails.map((coupon) => (
                          <span key={coupon.code} className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                            <Tag className="size-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">{coupon.code}</span>
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>

                <div className="flex items-baseline justify-between gap-2 border-t border-border/65 pt-4">
                  <span className="text-sm font-semibold text-foreground">{t("grandTotal")}</span>
                  <div className="shrink-0 text-right tabular-nums">
                    <p aria-live="polite" aria-atomic="true" className="text-[23px] leading-tight font-semibold text-primary">
                      {formatPrice(totalAmount, locale, currency)}
                    </p>
                    {totalSavings > 0 && (
                      <p className="mt-1 text-xs font-medium text-primary">
                        {locale === "vi" ? "Tiết kiệm" : "Saved"} {formatPrice(totalSavings, locale, currency)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="hidden space-y-2.5 lg:block">
                  {checkoutAction}
                  {checkoutFeedback}
                  <p className="mx-auto max-w-64 text-center text-xs leading-snug text-muted-foreground">
                    {locale === "vi" ? "Bằng việc đặt hàng, bạn đồng ý với điều khoản mua hàng." : "By placing your order, you agree to the store terms."}
                  </p>
                </div>
              </div>
              </Section>
            </div>
          </div>
        </div>
      </form>

      <div className="fixed inset-x-0 bottom-0 z-50 border-t border-border/80 bg-card/95 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-md sm:px-6 lg:hidden">
        <div className="mb-2.5 flex items-baseline justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">{t("grandTotal")}</span>
          <div className="text-right tabular-nums">
            <p className="text-lg leading-tight font-semibold text-primary">{formatPrice(totalAmount, locale, currency)}</p>
            {totalSavings > 0 && (
              <p className="mt-0.5 text-xs text-primary">
                {locale === "vi" ? "Tiết kiệm" : "Saved"} {formatPrice(totalSavings, locale, currency)}
              </p>
            )}
          </div>
        </div>
        {checkoutAction}
        {checkoutFeedback && <div className="mt-2">{checkoutFeedback}</div>}
      </div>

      <VoucherPickerDialog
        open={isVoucherDialogOpen}
        onClose={() => setIsVoucherDialogOpen(false)}
        subtotal={subtotal}
        cartVariantIds={cartItems.map(({ variantId }) => variantId)}
        appliedCoupons={appliedCouponsWithDetails}
        isInstantDelivery={isSelectedCarrierInstant}
        shippingCarrier={selectedCarrier}
        shippingServiceType={selectedCarrierSettings?.serviceType}
        onApply={(coupon) =>
          setAppliedCoupons((prev) => {
            if (prev.some((c) => c.code === coupon.code)) return prev;
            return [...prev, coupon];
          })
        }
        onRemove={removeCoupon}
      />

      {locale === "vi" && (
        <ZaloLoginDialog
          open={isZaloLoginOpen}
          onOpenChange={setIsZaloLoginOpen}
          showPasswordLogin
          onSuccess={async () => {
            await queryClient.invalidateQueries({
              queryKey: ["user-addresses"],
            });
            await refetchAddresses();
            router.refresh();
            setIsAddressBookOpen(true);
          }}
        />
      )}
    </div>
  );
}
