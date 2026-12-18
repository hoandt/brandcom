"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, Check, ChevronRight, Gift, LoaderCircle, MapPin, Minus, Plus, QrCode, Truck, Zap } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AddressPayload } from "@/components/checkout/address-book-modal";
import { addressBookQueryOptions, checkoutLocationFromAddress } from "@/components/checkout/address-book-query";
import { ProductDeliveryDetails, ProductPurchaseAssurances } from "@/components/store/product-purchase-benefits";
import { productActivityQueryOptions } from "@/components/storefront/product-urgency";
import { Button } from "@/components/ui/button";
import { GRAB_CARRIER } from "@/lib/shipping/carrier-availability";
import { getCheckoutCarriers, getVisibleShippingCarriers, shippingCarriersQueryOptions } from "@/lib/shipping/storefront-carriers";
import { cn, formatPrice } from "@/lib/utils";
import { checkoutPaymentPath } from "@/lib/vietqr-checkout-navigation";
import { getBestBogoDiscount, getBogoReward, isBogoBenefit } from "@/lib/voucher/bogo";
import { cartVouchersQueryOptions } from "@/lib/voucher/cart-vouchers";
import { getAutomaticPaymentDiscount } from "@/lib/voucher/payment-discount";
import { getAutomaticShippingDiscount, isInstantShipping } from "@/lib/voucher/shipping-discount";
import type { CartItem } from "@/stores/cart-store";
import {
  clearQuickOrderConfirmation,
  createQuickOrderKey,
  readQuickOrderAddress,
  readQuickOrderConfirmation,
  saveQuickOrderAddress,
  saveQuickOrderConfirmation,
  type QuickOrderConfirmation,
  type QuickOrderPayment,
  type QuickOrderSelection,
} from "./quick-order-confirmation";

const AddressBookModal = dynamic(
  () => import("@/components/checkout/address-book-modal").then((module) => module.AddressBookModal),
  {
    ssr: false,
    loading: function AddressBookLoading() {
      const t = useTranslations("Product.quickOrder");
      return <p role="status" className="m-0 mt-2 text-xs text-muted-foreground">{t("loadingAddresses")}</p>;
    },
  },
);

const ZaloLoginDialog = dynamic(
  () => import("@/components/auth/zalo-login-dialog").then((module) => module.ZaloLoginDialog),
  {
    ssr: false,
    loading: function ZaloVerificationLoading() {
      const t = useTranslations("Product.quickOrder");
      return <p role="status" className="m-0 text-xs text-muted-foreground">{t("verifyToOrder")}</p>;
    },
  },
);

type PlacedOrder = { orderId: string; orderNumber: string; resumed?: boolean };
type Selection = Omit<QuickOrderSelection, "orderKey">;
type OrderRequest = { payload: Record<string, unknown>; selection: QuickOrderSelection };
type OrderVerification = { id: string; phone: string; orderKey: string };

type Props = {
  item: CartItem;
  productSlug: string;
  stock: number;
  currency: string;
  signedIn: boolean;
  confirmationId?: string;
  cartAction: ReactNode;
  offerDetails: ReactNode;
  deliveryDetails: ComponentProps<typeof ProductDeliveryDetails> & ComponentProps<typeof ProductPurchaseAssurances>;
  addressOpen: boolean;
  onAddressOpenChange: (open: boolean) => void;
};

function selectionKey({ variantId, quantity, address, carrierId, paymentMethod }: Selection) {
  return JSON.stringify([
    variantId, quantity, address.name, address.phone, address.address,
    address.provinceId, address.districtId, address.wardId, carrierId, paymentMethod,
  ]);
}

function orderDestination(locale: string, order: PlacedOrder, paymentMethod?: QuickOrderPayment) {
  return paymentMethod === "VNPAY"
    ? checkoutPaymentPath(locale, order.orderId, order.resumed)
    : `/${locale}/account/orders/${encodeURIComponent(order.orderId)}`;
}

const quickCard = "overflow-hidden rounded-[12px] border border-black/[0.07] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)]";
const quickSectionHeading = "m-0 font-sans text-[11px] leading-snug font-bold uppercase tracking-[0.04em] text-foreground";
const quickLogoTile = "grid h-8 w-11 shrink-0 place-items-center overflow-hidden rounded-[7px] border border-black/[0.06] bg-white px-1";
const quickIconTile = "grid h-8 w-11 shrink-0 place-items-center rounded-[7px] border border-black/[0.06] bg-[#faf8f6] text-foreground";
const quickQuantityButton = "grid size-6 shrink-0 place-items-center rounded-full text-foreground/80 transition-colors hover:bg-muted hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:opacity-35";

function QuickOrderItemPrice({ amount, locale, currency }: { amount: number; locale: string; currency: string }) {
  const resolvedCurrency = currency === "VND" || currency === "USD" || currency === "THB"
    ? currency
    : locale === "vi" ? "VND" : locale === "th" ? "THB" : "USD";
  const parts = new Intl.NumberFormat(locale === "vi" ? "vi-VN" : locale === "th" ? "th-TH" : "en-US", {
    style: "currency",
    currency: resolvedCurrency,
  }).formatToParts(amount);

  return (
    <span className="inline-flex items-baseline text-[16px] leading-none font-bold tracking-tight text-primary tabular-nums">
      {parts.map((part, index) =>
        part.type === "currency" ? (
          <span
            key={index}
            className={cn("text-[11px] font-medium text-muted-foreground", index === 0 ? "mr-0.5" : "ml-0.5")}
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

function renderQuickCarrierLogo(carrierId: string, isInstant: boolean) {
  const normalized = carrierId.trim().toLowerCase();
  if (normalized === GRAB_CARRIER) {
    return (
      <span className={quickLogoTile} aria-hidden="true">
        <Image src="/grab-logo.webp" alt="" width={256} height={256} unoptimized className="h-6 w-full object-contain" />
      </span>
    );
  }
  if (normalized === "spx" || normalized.includes("spx")) {
    return (
      <span className={quickLogoTile} aria-hidden="true">
        <Image src="/spx-express-logo.svg" alt="" width={75} height={30} unoptimized className="h-3.5 w-full object-contain" />
      </span>
    );
  }
  const FallbackIcon = isInstant ? Zap : Truck;
  return (
    <span className={quickIconTile} aria-hidden="true">
      <FallbackIcon className="size-4" />
    </span>
  );
}

export function QuickOrderForm({
  item, productSlug, stock, currency, signedIn, confirmationId, cartAction, offerDetails, deliveryDetails, addressOpen, onAddressOpenChange,
}: Props) {
  const t = useTranslations("Product.quickOrder");
  const checkout = useTranslations("Checkout");
  const deals = useTranslations("Promotions");
  const locale = useLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [quantityChoice, setQuantityChoice] = useState({ variantId: item.variantId, quantity: 1 });
  const [addressId, setAddressId] = useState<string>();
  const [deliveryDraft, setDeliveryDraft] = useState<AddressPayload>();
  const [preferTemporaryAddress, setPreferTemporaryAddress] = useState(false);
  const [carrierChoice, setCarrierChoice] = useState<{ provinceId: string; carrierId: string }>();
  const [payment, setPayment] = useState<QuickOrderPayment>("Cash on Delivery");
  const [orderVerification, setOrderVerification] = useState<OrderVerification>();
  const [returningConfirmation, setReturningConfirmation] = useState<QuickOrderConfirmation>();
  const [confirmationMessage, setConfirmationMessage] = useState<"reviewOrder" | "totalChanged">();
  const [isResumingOrder, startOrderResume] = useTransition();
  const [isOpeningOrder, startOrderNavigation] = useTransition();
  const activeVerification = useRef<OrderVerification>(null);
  const mounted = useRef(false);
  const restoredId = useRef<string>(null);
  const attempt = useRef<{ selection: string; key: string }>(null);
  const submitting = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const address = readQuickOrderAddress();
    if (address) setDeliveryDraft((current) => current ?? address);

    return () => {
      mounted.current = false;
      const verification = activeVerification.current;
      activeVerification.current = null;
      if (verification) clearQuickOrderConfirmation(verification.orderKey);
    };
  }, []);

  useEffect(() => {
    if (!confirmationId || !signedIn || restoredId.current === confirmationId) return;
    restoredId.current = confirmationId;
    const confirmation = readQuickOrderConfirmation(confirmationId);
    if (!confirmation || confirmation.productSlug !== productSlug || confirmation.variantId !== item.variantId) {
      setConfirmationMessage("reviewOrder");
      return;
    }

    setDeliveryDraft(confirmation.address);
    setPreferTemporaryAddress(true);
    setQuantityChoice({ variantId: confirmation.variantId, quantity: confirmation.quantity });
    setCarrierChoice({ provinceId: confirmation.address.provinceId, carrierId: confirmation.carrierId });
    setPayment(confirmation.paymentMethod);
    setReturningConfirmation(confirmation);

    void queryClient.invalidateQueries({ queryKey: shippingCarriersQueryOptions.queryKey });
    void queryClient.invalidateQueries({ queryKey: cartVouchersQueryOptions([confirmation.variantId]).queryKey });
  }, [confirmationId, item.variantId, productSlug, queryClient, signedIn]);

  const quantity = Math.min(Math.max(1, stock), quantityChoice.variantId === item.variantId ? quantityChoice.quantity : 1);
  const isCod = payment === "Cash on Delivery";
  const items = useMemo(() => [{ ...item, quantity }], [item, quantity]);
  const subtotal = item.price * quantity;
  const price = (amount: number) => formatPrice(amount, locale, currency);

  const addresses = useQuery({ ...addressBookQueryOptions, enabled: signedIn && stock > 0 });
  const authenticated = signedIn && addresses.error?.message !== "Unauthorized";
  const savedAddresses = authenticated ? addresses.data ?? [] : [];
  const savedAddress = savedAddresses.find(({ id }) => id === addressId)
    ?? savedAddresses.find(({ isDefault }) => isDefault)
    ?? savedAddresses[0];
  const editDeliveryDraft = !authenticated || preferTemporaryAddress || Boolean(deliveryDraft && !savedAddress);
  const isLoadingSavedAddress = authenticated && addresses.isLoading && !preferTemporaryAddress;
  const addressLoadError = authenticated && addresses.isError && !deliveryDraft;
  const address = editDeliveryDraft ? deliveryDraft : savedAddress;
  const location = useMemo(() =>
    address?.name && address.phone && address.address && address.provinceName && address.wardName
      ? checkoutLocationFromAddress(address) : null, [address]);
  const addressLine = address && [...new Set([address.address, address.wardName, address.districtName, address.provinceName].filter(Boolean))].join(", ");

  const canShip = stock > 0 && Boolean(location) && !isLoadingSavedAddress;
  const carriers = useQuery({ ...shippingCarriersQueryOptions, enabled: stock > 0 });
  const visibleCarriers = getVisibleShippingCarriers(carriers.data ?? [])
    .sort((a, b) => Number(b.id === GRAB_CARRIER) - Number(a.id === GRAB_CARRIER));
  const availableCarriers = getCheckoutCarriers(carriers.data ?? [], location?.province)
    .filter(({ isAvailableNow }) => isAvailableNow !== false);
  const displayedCarriers = canShip ? availableCarriers : visibleCarriers;
  const preferredCarrier = carrierChoice?.provinceId === address?.provinceId ? carrierChoice?.carrierId : undefined;
  const carrier = availableCarriers.find(({ id }) => id === preferredCarrier) ?? availableCarriers[0];
  const hasInstantCarrier = availableCarriers.some((option) =>
    isInstantShipping({ carrier: option.id, serviceType: option.serviceType }),
  );
  const instantQuoteStreet = address?.address?.trim() ?? "";
  const instantQuoteWard = address?.wardName?.trim() ?? "";
  const instantQuoteProvince = address?.provinceName?.trim() ?? "";
  const instantQuoteLat = typeof address?.latitude === "number" && Number.isFinite(address.latitude) ? address.latitude : undefined;
  const instantQuoteLng = typeof address?.longitude === "number" && Number.isFinite(address.longitude) ? address.longitude : undefined;
  const instantQuoteCod = isCod ? subtotal : 0;
  const instantQuote = useQuery<{
    ok: true;
    currency: "VND";
    options: { service: string; label: string; fee: number }[];
    cheapestFee: number | null;
  }>({
    queryKey: [
      "instant-shipping-quote",
      instantQuoteStreet,
      instantQuoteWard,
      instantQuoteProvince,
      instantQuoteLat ?? null,
      instantQuoteLng ?? null,
      instantQuoteCod,
    ],
    enabled: canShip && hasInstantCarrier && Boolean(instantQuoteStreet && instantQuoteWard && instantQuoteProvince),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
    queryFn: async () => {
      const response = await fetch("/api/shipping/instant-quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          street: instantQuoteStreet,
          ward: instantQuoteWard,
          province: instantQuoteProvince,
          cod: instantQuoteCod,
          ...(instantQuoteLat !== undefined && instantQuoteLng !== undefined
            ? { latitude: instantQuoteLat, longitude: instantQuoteLng }
            : {}),
        }),
      });
      if (!response.ok) throw new Error("Instant quote unavailable");
      return response.json();
    },
  });
  const isInstantCarrier = isInstantShipping({
    carrier: carrier?.id,
    serviceType: carrier?.serviceType,
  });
  const isWaitingInstantQuote = canShip && isInstantCarrier && instantQuote.isPending;
  const baseShippingFee = !canShip || !carrier
    ? undefined
    : isInstantCarrier
      ? (instantQuote.isPending ? undefined : (instantQuote.data?.cheapestFee ?? carrier.quickOrderFee))
      : carrier.quickOrderFee;

  const voucherOptions = cartVouchersQueryOptions([item.variantId]);
  const offers = useQuery({ ...voucherOptions, enabled: stock > 0, refetchInterval: false });
  const eligibleOffers = offers.data ?? [];
  const automaticShipping = baseShippingFee !== undefined
    ? getAutomaticShippingDiscount(eligibleOffers, {
      subtotal,
      shippingFee: baseShippingFee,
      carrier: carrier?.id,
      serviceType: carrier?.serviceType,
      isInstant: isInstantCarrier,
    })
    : { discount: 0 };
  const shippingFee = baseShippingFee !== undefined
    ? Math.max(0, baseShippingFee - automaticShipping.discount)
    : undefined;
  const { discount: bogo, offer: appliedBogo } = getBestBogoDiscount(eligibleOffers, items, subtotal);
  const availableBogoOffer = bogo === 0
    ? eligibleOffers.find((offer) =>
      isBogoBenefit(offer.benefit)
      && offer.benefit.type === "cheapest_free"
      && offer.eligibleVariantIds?.includes(item.variantId)
    )
    : undefined;
  const discountSubtotal = { subtotal, remainingSubtotal: subtotal - bogo };
  const codSavings = getAutomaticPaymentDiscount(eligibleOffers, { ...discountSubtotal, method: "cod" });
  const qrSavings = getAutomaticPaymentDiscount(eligibleOffers, { ...discountSubtotal, method: "online" });
  const discount = bogo + (isCod ? codSavings : qrSavings);
  const estimatedSubtotal = Math.max(0, subtotal - discount);
  const total = shippingFee !== undefined && offers.isSuccess ? estimatedSubtotal + shippingFee : undefined;

  const appliedPromoChips: { key: string; label: string }[] = [];
  if (offers.isSuccess) {
    if (bogo > 0) {
      const bogoLabel = getBogoReward(appliedBogo?.benefit) ? deals("rewardDiscount") : deals("bogo");
      appliedPromoChips.push({ key: "bogo", label: `${bogoLabel} (−${price(bogo)})` });
    }
    if (canShip && !isCod && qrSavings > 0) {
      appliedPromoChips.push({ key: "vietqr", label: `${checkout("vietQrDiscount")} (−${price(qrSavings)})` });
    } else if (canShip && isCod && codSavings > 0) {
      appliedPromoChips.push({ key: "cod", label: `${checkout("codDiscount")} (−${price(codSavings)})` });
    }
  }

  function requestOrderVerification(selection: QuickOrderSelection) {
    if (activeVerification.current) return;
    const id = saveQuickOrderConfirmation(selection);
    if (!id) {
      setConfirmationMessage("reviewOrder");
      return;
    }

    const verification = { id, phone: selection.address.phone, orderKey: selection.orderKey };
    activeVerification.current = verification;
    setOrderVerification(verification);
  }

  function closeOrderVerification(verification: OrderVerification) {
    if (activeVerification.current === verification) {
      activeVerification.current = null;
      clearQuickOrderConfirmation(verification.orderKey);
    }
    setOrderVerification((current) => current === verification ? undefined : current);
  }

  function resumeVerifiedOrder(verification: OrderVerification) {
    if (activeVerification.current !== verification) return;
    activeVerification.current = null;
    void queryClient.resetQueries({ queryKey: addressBookQueryOptions.queryKey, exact: true });

    const confirmation = readQuickOrderConfirmation(verification.id);
    if (!confirmation) {
      setConfirmationMessage("reviewOrder");
      router.refresh();
      return;
    }

    const params = new URLSearchParams(window.location.search);
    params.set("variant", confirmation.variantId);
    params.set("quickOrder", confirmation.id);
    const returnTo = `/${locale}/products/${encodeURIComponent(confirmation.productSlug)}?${params}#quick-order`;
    startOrderResume(() => router.replace(returnTo, { scroll: false }));
  }

  const order = useMutation({
    mutationFn: async ({ payload, selection }: OrderRequest): Promise<PlacedOrder> => {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, quickOrderKey: selection.orderKey }),
      }).catch(() => null);
      if (!response) throw new Error(checkout("errorOrder"));
      const result = await response.json().catch(() => null);
      if (response.ok && result?.orderId && result.orderNumber) return result;

      const invalidate = (queryKey: readonly unknown[]) => void queryClient.invalidateQueries({ queryKey });
      switch (result?.code) {
        case "UNAUTHORIZED":
          invalidate(addressBookQueryOptions.queryKey);
          requestOrderVerification(selection);
          throw new Error(t("verifyToOrder"));
        case "VIETQR_UNAVAILABLE":
          setPayment("Cash on Delivery");
          throw new Error(t("vietQrUnavailable"));
        case "BUNDLE_PRICE_CHANGED":
          invalidate(productActivityQueryOptions(productSlug).queryKey);
          throw new Error(t("priceChanged"));
        case "BOGO_OFFER_CHANGED":
        case "CHECKOUT_TOTAL_CHANGED":
          invalidate(voucherOptions.queryKey);
          throw new Error(t("totalChanged"));
        case "SHIPPING_CARRIER_UNAVAILABLE":
        case "SHIPPING_RATE_CHANGED":
          invalidate(shippingCarriersQueryOptions.queryKey);
          throw new Error(checkout(result.code === "SHIPPING_RATE_CHANGED" ? "shippingRateChanged" : "shippingCarrierUnavailable"));
        default:
          invalidate(productActivityQueryOptions(productSlug).queryKey);
          throw new Error(checkout("errorOrder"));
      }
    },
    retry: false,
    onError: () => { submitting.current = false; },
    onSuccess: (placedOrder, { selection }) => {
      clearQuickOrderConfirmation(selection.orderKey);
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: productActivityQueryOptions(productSlug).queryKey });
      if (!mounted.current) return;

      if (confirmationId) {
        const url = new URL(window.location.href);
        url.searchParams.delete("quickOrder");
        window.history.replaceState(null, "", url);
      }
      startOrderNavigation(() => router.push(orderDestination(locale, placedOrder, selection.paymentMethod)));
    },
  });

  const isSubmittingOrder = order.isPending || isResumingOrder || isOpeningOrder
    || Boolean(returningConfirmation && (carriers.isFetching || offers.isFetching));
  const canSubmit = shippingFee !== undefined && !orderVerification && !isSubmittingOrder
    && !carriers.isError && !carriers.isFetching && !offers.isFetching
    && !isWaitingInstantQuote && !(isInstantCarrier && instantQuote.isFetching);

  const selection = useMemo<Selection | undefined>(() => address && carrier && baseShippingFee !== undefined && total !== undefined
    ? {
      productSlug, variantId: item.variantId, quantity, address, carrierId: carrier.id,
      paymentMethod: payment, currency, subtotal, shippingFee: baseShippingFee, total,
    }
    : undefined, [address, baseShippingFee, carrier, currency, item.variantId, payment, productSlug, quantity, subtotal, total]);
  const payload = useMemo(() => selection && location && carrier && {
    customerName: selection.address.name,
    customerPhone: selection.address.phone,
    address: selection.address.address,
    location,
    items,
    paymentMethod: payment,
    shippingCarrier: carrier.id,
    shippingFee: selection.shippingFee,
    subtotal,
    totalAmount: selection.total,
    expectedBogoDiscount: bogo,
    shippingParams: {
      carrier: carrier.id,
      serviceType: carrier.serviceType,
      parcel: { weight: 200, length: 10, width: 10, height: 10 },
      location,
      recipient: { name: selection.address.name, phone: selection.address.phone },
      address: selection.address.address,
      ...(instantQuoteLat !== undefined && instantQuoteLng !== undefined
        ? { latitude: instantQuoteLat, longitude: instantQuoteLng }
        : {}),
      paymentMethod: payment,
      isCod,
      codAmount: selection.total,
    },
  }, [bogo, carrier, instantQuoteLat, instantQuoteLng, isCod, items, location, payment, selection, subtotal]);

  const placeOrder = order.mutate;
  useEffect(() => {
    if (!returningConfirmation || !authenticated || !canSubmit || !selection || !payload || submitting.current) return;
    setReturningConfirmation(undefined);
    const confirmation = returningConfirmation;
    const key = selectionKey(selection);
    const sameSelection = key === selectionKey(confirmation);
    if (sameSelection) attempt.current = { selection: key, key: confirmation.orderKey };
    if (
      confirmation.expiresAt <= Date.now() ||
      !sameSelection ||
      selection.currency !== confirmation.currency ||
      selection.subtotal !== confirmation.subtotal ||
      selection.shippingFee !== confirmation.shippingFee ||
      selection.total !== confirmation.total
    ) {
      clearQuickOrderConfirmation(confirmation.orderKey);
      setConfirmationMessage(selection.total !== confirmation.total ? "totalChanged" : "reviewOrder");
      return;
    }

    submitting.current = true;
    placeOrder({ payload, selection: { ...selection, orderKey: confirmation.orderKey } });
  }, [returningConfirmation, authenticated, canSubmit, selection, payload, placeOrder]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !canSubmit || !selection || !payload) return;

    setReturningConfirmation(undefined);
    setConfirmationMessage(undefined);
    const key = selectionKey(selection);
    if (attempt.current?.selection !== key) attempt.current = { selection: key, key: createQuickOrderKey() };
    const confirmed = { ...selection, orderKey: attempt.current.key };
    const priorConfirmation = confirmationId ? readQuickOrderConfirmation(confirmationId) : undefined;
    if (priorConfirmation && priorConfirmation.orderKey !== confirmed.orderKey) {
      clearQuickOrderConfirmation(priorConfirmation.orderKey);
    }
    if (!authenticated) {
      requestOrderVerification(confirmed);
      return;
    }

    submitting.current = true;
    placeOrder({ payload, selection: confirmed });
  }

  const showQuickOrder = stock > 0 || addressOpen || orderVerification || order.data || order.isPending || order.isError;
  const needsAddress = stock > 0 && !location && !isLoadingSavedAddress && !addressLoadError;
  const orderHref = order.data && orderDestination(locale, order.data, order.variables?.selection.paymentMethod);
  const payments: { value: QuickOrderPayment; label: string; subtitle?: string; savings: number }[] = [
    { value: "Cash on Delivery", label: checkout("cod"), subtitle: checkout("codDescription"), savings: codSavings },
  ];
  if (currency === "VND") payments.push({ value: "VNPAY", label: checkout("qrBankTransfer"), savings: qrSavings });

  const quickOrderCard = showQuickOrder && (
    <section
      id="quick-order"
      tabIndex={-1}
      aria-labelledby="quick-order-heading"
      aria-busy={isSubmittingOrder}
      inert={isSubmittingOrder || undefined}
      className="grid min-w-0 scroll-mt-24 gap-3.5 rounded-[16px] border border-[#e6e1dc] bg-[#f4f1ee] p-3.5 sm:p-4"
    >
      <header className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-[9px] border border-black/[0.06] bg-white text-muted-foreground shadow-[0_1px_2px_rgba(0,0,0,0.03)]" aria-hidden="true">
          <Zap className="size-4" strokeWidth={1.8} />
        </span>
        <div className="min-w-0">
          <h2 id="quick-order-heading" className="m-0 font-sans text-base leading-tight font-semibold tracking-tight text-muted-foreground">{t("title")}</h2>
          <p className="m-0 mt-0.5 text-xs leading-snug text-muted-foreground/85">{t("subtitle")}</p>
        </div>
      </header>
      <div className="grid min-w-0 gap-3">
      {order.data && orderHref ? (
        <div className={cn(quickCard, "grid gap-3 p-3")}>
          <div role="status" className="flex items-start gap-2 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <p className="m-0 font-semibold">{checkout(order.data.resumed ? "orderResumed" : "orderPlaced")}</p>
              <p className="m-0 break-words text-xs text-muted-foreground">{checkout("orderConfirmationNumber", { number: order.data.orderNumber })}</p>
            </div>
          </div>
          <Button size="sm" className="rounded-[10px]" render={<Link href={orderHref} prefetch={false} />}>
            {order.variables?.selection.paymentMethod === "VNPAY" ? t("continuePayment") : checkout("viewPlacedOrder")}
          </Button>
        </div>
      ) : (
        <form className="grid min-w-0 gap-2.5" onSubmit={submit}>
          <fieldset disabled={isSubmittingOrder || Boolean(orderVerification)} className="grid min-w-0 gap-2.5">
            {/* Compact Product Review Row */}
            <div className={cn(quickCard, "flex items-center gap-2.5 px-3 py-2.5 sm:gap-3")}>
              {item.image && (
                <Image src={item.image} alt="" width={52} height={52} unoptimized className="size-12 shrink-0 rounded-[9px] border border-[#eae7e5] bg-white object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <p className="m-0 line-clamp-2 text-[14px] leading-snug font-bold text-foreground break-words">
                  {item.productName || item.variantName}
                </p>
                {(item.variantName || item.sku) && (
                  <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs leading-snug text-muted-foreground">
                    {item.variantName && <span>{item.variantName}</span>}
                    {item.variantName && item.sku && <span aria-hidden="true">·</span>}
                    {item.sku && <span className="font-mono text-[11px] tracking-tight">SKU {item.sku}</span>}
                  </p>
                )}
                <div className="mt-1 flex items-baseline gap-1.5">
                  <QuickOrderItemPrice amount={subtotal} locale={locale} currency={currency} />
                  {quantity > 1 && (
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      {quantity} × {price(item.price)}
                    </span>
                  )}
                </div>
              </div>
              <div role="group" aria-label={t("quantity")} className="inline-flex shrink-0 items-center rounded-full border border-[#d6d2d0] bg-white px-0.5 py-0.5">
                <button
                  type="button"
                  disabled={quantity <= 1}
                  aria-label={t("decreaseQuantity")}
                  onClick={() => setQuantityChoice({ variantId: item.variantId, quantity: quantity - 1 })}
                  className={quickQuantityButton}
                >
                  <Minus className="size-3" aria-hidden="true" />
                </button>
                <output className="min-w-6 text-center text-xs font-bold tabular-nums text-foreground">{quantity}</output>
                <button
                  type="button"
                  disabled={quantity >= stock}
                  aria-label={t("increaseQuantity")}
                  onClick={() => setQuantityChoice({ variantId: item.variantId, quantity: quantity + 1 })}
                  className={quickQuantityButton}
                >
                  <Plus className="size-3" aria-hidden="true" />
                </button>
              </div>
            </div>

            {(appliedPromoChips.length > 0 || (availableBogoOffer && stock >= 2)) && (
              <div
                aria-label={t("appliedPromotions")}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-0.5"
              >
                {appliedPromoChips.map((chip) => (
                  <span
                    key={chip.key}
                    className="inline-flex items-center gap-1.5 text-[13px] leading-snug font-medium text-foreground"
                  >
                    <Check className="size-3.5 shrink-0 text-foreground" strokeWidth={2.2} aria-hidden="true" />
                    <span>{chip.label}</span>
                  </span>
                ))}
                {availableBogoOffer && stock >= 2 && (
                  <button
                    type="button"
                    onClick={() => setQuantityChoice({ variantId: item.variantId, quantity: Math.min(stock, Math.max(2, quantity + 1)) })}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-white px-2.5 py-0.5 text-xs leading-snug font-semibold text-primary transition-colors hover:bg-[#f7f6f6]"
                  >
                    <Gift className="size-3 shrink-0" aria-hidden="true" />
                    <span>{t("bogoUnlockHint")}</span>
                  </button>
                )}
              </div>
            )}

            {/* Shipping Address */}
            <div role="group" aria-labelledby="quick-order-address-heading" className="min-w-0">
              <div className="flex items-baseline justify-between gap-2 pb-1.5">
                <h3 id="quick-order-address-heading" className={quickSectionHeading}>{t("shippingAddress")}</h3>
                {address && !isLoadingSavedAddress && !addressLoadError && (
                  <button
                    type="button"
                    onClick={() => onAddressOpenChange(true)}
                    className="text-xs font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {t("changeAddress")}
                  </button>
                )}
              </div>
              <div className={cn("overflow-hidden rounded-[10px] shadow-[0_1px_3px_rgba(0,0,0,0.04)]", needsAddress ? "border border-dashed border-[#c9c2bc] bg-white" : "border border-black/[0.07] bg-white")}>
                {isLoadingSavedAddress ? (
                  <div role="status" className="grid min-h-14 content-center gap-2 p-2.5 motion-safe:animate-pulse">
                    <span className="sr-only">{t("loadingAddresses")}</span>
                    <span aria-hidden="true" className="h-2.5 w-1/3 rounded-sm bg-muted" />
                    <span aria-hidden="true" className="h-2.5 w-2/3 rounded-sm bg-muted" />
                  </div>
                ) : addressLoadError ? (
                  <p role="alert" className="m-0 p-2.5 text-xs text-destructive">
                    {t("addressesError")}{" "}
                    <button type="button" className="font-medium underline" onClick={() => void addresses.refetch()}>{checkout("retryBundlePrices")}</button>
                  </p>
                ) : (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => onAddressOpenChange(true)}
                    className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm transition-colors hover:bg-[#f7f6f6] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-[8px] border border-[#eae7e5] bg-white text-primary" aria-hidden="true">
                      <MapPin className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      {address ? (
                        <>
                          <span className="flex flex-wrap items-baseline gap-x-1.5 text-[13px] leading-snug">
                            <span className="min-w-0 font-bold capitalize text-foreground break-words">{address.name}</span>
                            <span className="whitespace-nowrap font-normal text-foreground/85 tabular-nums">{address.phone}</span>
                          </span>
                          <span className="mt-0.5 block text-xs leading-snug break-words text-foreground/75">{addressLine}</span>
                          {!location && <span className="block text-[11px] text-destructive">{t("completeAddress")}</span>}
                        </>
                      ) : (
                        <span className="text-[13px] font-semibold text-primary">
                          {t(editDeliveryDraft ? "enterAddress" : "chooseAddress")}
                        </span>
                      )}
                    </span>
                    <ChevronRight className={cn("size-4 shrink-0", needsAddress ? "text-primary" : "text-foreground/70")} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Shipping Carrier — always shows all available providers */}
            <div className="min-w-0 empty:hidden">
              <div className="pb-1.5">
                <h3 className={quickSectionHeading}>{t("shipping")}</h3>
              </div>
              <div className="space-y-2">
                {carriers.isLoading ? (
                  <div className="h-14 rounded-[10px] bg-muted/70 motion-safe:animate-pulse" />
                ) : carriers.isError ? (
                  <p role="status" className="m-0 rounded-[9px] bg-destructive/5 p-2.5 text-xs text-destructive">
                    {checkout("shippingCarriersError")}{" "}
                    <button type="button" onClick={() => void carriers.refetch()} className="font-medium underline">{checkout("retryBundlePrices")}</button>
                  </p>
                ) : displayedCarriers.length === 0 ? (
                  <p role="status" className="m-0 rounded-[9px] bg-muted/60 p-2.5 text-xs text-muted-foreground">{checkout("shippingCarriersEmpty")}</p>
                ) : (
                  displayedCarriers.map((option) => {
                    const isSelected = canShip && option.id === carrier?.id;
                    const isInstantOption = isInstantShipping({ carrier: option.id, serviceType: option.serviceType });
                    const service = checkout(isInstantOption ? "shippingInstant" : option.serviceType === 3 ? "shippingEconomy" : "shippingStandard");
                    const estimate = option.estimatedDelivery === "1-3 business days"
                      ? checkout("shippingStandardEstimate")
                      : option.estimatedDelivery;
                    const optionBaseFee = isInstantOption
                      ? (canShip ? (instantQuote.data?.cheapestFee ?? option.quickOrderFee) : option.quickOrderFee)
                      : option.quickOrderFee;
                    const showInstantLoading = isInstantOption && canShip && instantQuote.isPending;
                    const showInstantPendingAddress = isInstantOption && !canShip;
                    const optionAutoShipping = getAutomaticShippingDiscount(eligibleOffers, {
                      subtotal,
                      shippingFee: optionBaseFee,
                      carrier: option.id,
                      serviceType: option.serviceType,
                      isInstant: isInstantOption,
                    });
                    const optionEffectiveFee = Math.max(0, optionBaseFee - optionAutoShipping.discount);

                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={canShip ? isSelected : undefined}
                        onClick={() => {
                          if (canShip && address) {
                            setCarrierChoice({ provinceId: address.provinceId, carrierId: option.id });
                          } else {
                            onAddressOpenChange(true);
                          }
                        }}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-[10px] border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                          isSelected
                            ? "border-primary bg-[#fdf6f8] ring-1 ring-inset ring-primary/30 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
                            : "border-black/[0.07] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:border-foreground/25",
                        )}
                      >
                        {canShip && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              "grid size-4 shrink-0 place-items-center rounded-full border bg-card",
                              isSelected ? "border-primary" : "border-muted-foreground/55",
                            )}
                          >
                            {isSelected && <span className="size-2 rounded-full bg-primary" />}
                          </span>
                        )}
                        {renderQuickCarrierLogo(option.id, isInstantOption)}
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="text-[13px] font-bold text-foreground">{option.name}</span>
                            {option.id === GRAB_CARRIER && (
                              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] leading-tight font-semibold text-primary">
                                {checkout("shippingRecommended")}
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-foreground/75">
                            {[service, estimate, option.operatingHoursLabel].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="shrink-0 text-right text-[13px] font-bold whitespace-nowrap tabular-nums">
                          {showInstantPendingAddress ? (
                            <span className="text-muted-foreground">—</span>
                          ) : showInstantLoading ? (
                            <span className="inline-block h-4 w-14 rounded bg-muted align-middle motion-safe:animate-pulse" aria-hidden="true" />
                          ) : optionEffectiveFee === 0 ? (
                            <span className="inline-flex items-baseline gap-1.5">
                              {optionBaseFee > 0 && (
                                <del className="text-[11px] font-normal text-muted-foreground">{price(optionBaseFee)}</del>
                              )}
                              <span className="text-primary">{checkout("free")}</span>
                            </span>
                          ) : optionAutoShipping.discount > 0 ? (
                            <span className="inline-flex items-baseline gap-1.5">
                              <del className="text-[11px] font-normal text-muted-foreground">{price(optionBaseFee)}</del>
                              <span className="text-primary">{price(optionEffectiveFee)}</span>
                            </span>
                          ) : (
                            price(optionBaseFee)
                          )}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Payment Method — shown once a delivery address is entered */}
            {canShip && (
              <fieldset className="min-w-0">
                <legend className={cn(quickSectionHeading, "pb-1.5")}>{checkout("paymentMethod")}</legend>
                <div className="space-y-2">
                  {payments.map(({ value, label, subtitle, savings }) => {
                    const isSelected = payment === value;
                    return (
                      <label
                        key={value}
                        data-pdp-vietqr={value === "VNPAY" ? "" : undefined}
                        className={cn(
                          "relative flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-[10px] border px-3 py-2.5 text-left transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                          isSelected
                            ? "border-primary bg-[#fdf6f8] ring-1 ring-inset ring-primary/30 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
                            : "border-black/[0.07] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:border-foreground/25",
                        )}
                      >
                        <input
                          type="radio"
                          name="quick-order-payment"
                          value={value}
                          checked={isSelected}
                          onChange={() => setPayment(value)}
                          aria-label={label}
                          aria-describedby={savings > 0 ? `quick-order-savings-${value === "VNPAY" ? "qr" : "cod"}` : undefined}
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={cn(
                            "grid size-4 shrink-0 place-items-center rounded-full border bg-card",
                            isSelected ? "border-primary" : "border-muted-foreground/55",
                          )}
                        >
                          {isSelected && <span className="size-2 rounded-full bg-primary" />}
                        </span>
                        <span className={quickIconTile} aria-hidden="true">
                          {value === "VNPAY" ? <QrCode className="size-4" /> : <Banknote className="size-4" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] leading-snug font-bold text-foreground">
                            {label}
                          </span>
                          {savings > 0 ? (
                            <span id={`quick-order-savings-${value === "VNPAY" ? "qr" : "cod"}`} className="mt-0.5 block text-[11px] leading-snug font-semibold text-primary">
                              {checkout("paymentOptionSavings", { amount: price(savings) })}
                            </span>
                          ) : subtitle ? (
                            <span className="mt-0.5 block text-[11px] leading-snug text-foreground/75">{subtitle}</span>
                          ) : null}
                        </span>
                        {value === "VNPAY" && (
                          <span className="flex shrink-0 items-center gap-1.5">
                            <Image src="/vietqr-logo.png" alt="VietQR" width={52} height={18} unoptimized className="h-3.5 w-auto object-contain" />
                            <Image src="/napas-logo.webp" alt="NAPAS" width={56} height={15} unoptimized className="h-3 w-auto object-contain opacity-85" />
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}
          </fieldset>

          {canShip && offers.isLoading && <p role="status" className="m-0 px-1 text-xs text-muted-foreground">{checkout("loadingPaymentOffers")}</p>}
          {canShip && offers.isError && (
            <p role="alert" className="m-0 px-1 text-xs text-destructive">
              {checkout("paymentOffersUnavailable")}{" "}
              <button type="button" className="font-medium underline" onClick={() => void offers.refetch()}>{checkout("retryBundlePrices")}</button>
            </p>
          )}

          {/* Compact Summary & CTA */}
          <div className="grid gap-2.5 border-t border-black/[0.08] pt-3">
            <dl className="m-0 grid gap-2 text-[13px] tabular-nums" aria-live="polite">
              {(total !== undefined || discount > 0) && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-foreground/85">{total === undefined ? checkout("itemsTotal") : t("estimatedSubtotal")}</dt>
                  <dd className="m-0 shrink-0 font-bold text-foreground">{price(subtotal)}</dd>
                </div>
              )}
              {shippingFee !== undefined && total !== undefined && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-foreground/85">
                    {checkout("deliveryCharge")}
                    {carrier ? ` (${carrier.name})` : ""}
                  </dt>
                  <dd className="m-0 shrink-0 font-bold">
                    {shippingFee === 0 ? (
                      <span className="inline-flex items-baseline gap-1.5">
                        {baseShippingFee !== undefined && baseShippingFee > 0 && (
                          <del className="text-xs font-normal text-muted-foreground">{price(baseShippingFee)}</del>
                        )}
                        <span className="text-primary">{checkout("free")}</span>
                      </span>
                    ) : automaticShipping.discount > 0 && baseShippingFee !== undefined ? (
                      <span className="inline-flex items-baseline gap-1.5">
                        <del className="text-xs font-normal text-muted-foreground">{price(baseShippingFee)}</del>
                        <span className="text-primary">{price(shippingFee)}</span>
                      </span>
                    ) : (
                      price(shippingFee)
                    )}
                  </dd>
                </div>
              )}
              {bogo > 0 && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-foreground/85">{getBogoReward(appliedBogo?.benefit) ? deals("rewardDiscount") : deals("bogo")}</dt>
                  <dd className="m-0 shrink-0 font-bold text-primary">−{price(bogo)}</dd>
                </div>
              )}
              {(isCod ? codSavings : qrSavings) > 0 && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-foreground/85">{checkout(isCod ? "codDiscount" : "vietQrDiscount")}</dt>
                  <dd className="m-0 shrink-0 font-bold text-primary">−{price(isCod ? codSavings : qrSavings)}</dd>
                </div>
              )}
              <div className="mt-1 flex items-baseline justify-between gap-2 rounded-[10px] border border-black/[0.06] bg-white px-3 py-2.5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                <dt className="text-sm font-medium text-foreground/85">{total === undefined ? t("estimatedSubtotal") : checkout("grandTotal")}</dt>
                <dd className="m-0 shrink-0 whitespace-nowrap text-[22px] leading-tight font-bold tracking-tight text-foreground tabular-nums">{price(total ?? estimatedSubtotal)}</dd>
              </div>
            </dl>
            {!canShip && <p className="m-0 text-xs text-muted-foreground">{t("shippingByAddress")}</p>}
            {confirmationMessage && <p role="status" className="m-0 text-xs text-primary">{t(confirmationMessage)}</p>}
            {order.isError && <p role="alert" className="m-0 text-xs text-destructive">{order.error.message}</p>}
            <Button
              type={needsAddress ? "button" : "submit"}
              onClick={needsAddress ? () => onAddressOpenChange(true) : undefined}
              disabled={isSubmittingOrder || Boolean(orderVerification) || (!needsAddress && (!canSubmit || !payload))}
              aria-haspopup={needsAddress || !authenticated ? "dialog" : undefined}
              className="h-auto min-h-11 w-full gap-2 rounded-[10px] px-3 py-2 text-center text-sm font-bold tracking-normal shadow-none hover:shadow-none sm:text-[15px]"
            >
              {needsAddress ? t("addAddressToOrder") : checkout("placeOrder")}
            </Button>
          </div>
        </form>
      )}

      {cartAction}
      {offerDetails}
      </div>

      {orderVerification && (
        <ZaloLoginDialog
          key={orderVerification.id}
          open
          orderConfirmation={{ phone: orderVerification.phone }}
          onOpenChange={(open) => { if (!open) closeOrderVerification(orderVerification); }}
          onSuccess={() => resumeVerifiedOrder(orderVerification)}
        />
      )}

      {addressOpen && !order.data && (editDeliveryDraft ? (
        <AddressBookModal
          isOpen
          showMap
          onOpenChange={onAddressOpenChange}
          draft={{ value: deliveryDraft, onConfirm: (address) => {
            saveQuickOrderAddress(address);
            setDeliveryDraft(address);
            setPreferTemporaryAddress(true);
          } }}
        />
      ) : (
        <AddressBookModal
          isOpen
          showMap
          onOpenChange={onAddressOpenChange}
          selectedAddressId={savedAddress?.id}
          onSelectAddress={(selected) => setAddressId(selected.id)}
        />
      ))}
    </section>
  );

  return (
    <>
      {quickOrderCard && (
        <div className="relative isolate min-w-0">
          {quickOrderCard}
          <div
            role="status"
            aria-atomic="true"
            className={cn(
              "absolute inset-0 z-10 grid place-items-center rounded-[14px] bg-background/65 px-3 motion-safe:transition-opacity motion-safe:duration-200",
              isSubmittingOrder ? "opacity-100" : "pointer-events-none opacity-0",
            )}
          >
            {isSubmittingOrder && (
              <span className="inline-flex items-center gap-2 rounded-sm border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground shadow-sm">
                <LoaderCircle className="size-4 shrink-0 text-primary motion-safe:animate-spin" aria-hidden="true" />
                {checkout("processing")}
              </span>
            )}
          </div>
        </div>
      )}
      {!showQuickOrder && <>{cartAction}{offerDetails}<ProductDeliveryDetails {...deliveryDetails} /></>}
      <ProductPurchaseAssurances {...deliveryDetails} />
    </>
  );
}
