"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type ComponentProps, type FormEvent, type ReactNode, type Ref } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Banknote, Check, ChevronRight, Gift, LoaderCircle, MapPin, Minus, Package, Pencil, Plus, QrCode, Truck, Zap } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useRouter } from "next/navigation";
import type { AddressPayload } from "@/components/checkout/address-book-modal";
import { addressBookQueryOptions, checkoutLocationFromAddress, saveAddress, updateSavedAddressCache } from "@/components/checkout/address-book-query";
import { ProductDeliveryDetails, ProductPurchaseAssurances } from "@/components/store/product-purchase-benefits";
import { productActivityQueryOptions } from "@/components/storefront/product-urgency";
import { Button } from "@/components/ui/button";
import { formatVietnamesePhone } from "@/lib/auth/phone-otp";
import { GRAB_CARRIER } from "@/lib/shipping/carrier-availability";
import { getCheckoutCarriers, getVisibleShippingCarriers, shippingCarriersQueryOptions, type ShippingCarrier } from "@/lib/shipping/storefront-carriers";
import { cn, formatPrice } from "@/lib/utils";
import { checkoutOrderPath, type PlacedOrder } from "@/lib/checkout-confirmation";
import { swiftHubEnabled } from "@/lib/swifthub-affiliate";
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
import { QuickOrderPinDialog, type DeliveryPin, type DeliveryPinUpdate } from "./quick-order-pin-dialog";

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

type Selection = Omit<QuickOrderSelection, "orderKey">;
type OrderRequest = { payload: Record<string, unknown>; selection: QuickOrderSelection };
type OrderVerification = { id: string; phone: string; orderKey: string };

type Props = {
  ref: Ref<HTMLElement>;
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
    ...(carrierId === GRAB_CARRIER ? [address.latitude, address.longitude] : []),
  ]);
}

function deliveryDestination(address: AddressPayload) {
  return JSON.stringify(["id" in address ? address.id : null, address.address.trim(), address.provinceId, address.wardId]);
}

function savedDeliveryPin(address?: AddressPayload): DeliveryPin | undefined {
  if (!address) return;
  const { latitude, longitude } = address;
  if (typeof latitude === "number" && Math.abs(latitude) <= 90
    && typeof longitude === "number" && Math.abs(longitude) <= 180) {
    return { latitude, longitude };
  }
}

const quickOption = "flex w-full min-w-0 items-center gap-2 rounded-lg border border-transparent px-2 py-2.5 text-left transition-colors";
const quickSelectedOption = "border-primary/25 bg-(--pdp-option-tint)";
const quickSectionHeading = "m-0 font-sans text-sm leading-tight font-semibold text-foreground";
const quickIconTile = "grid h-6 w-8 shrink-0 place-items-center text-foreground sm:w-9";
const quickAddressAction = "inline-flex min-h-6 items-center gap-1 rounded-sm text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary";
const quickQuantityButton = "grid size-7 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary disabled:opacity-40 sm:size-8";

function renderQuickCarrierLogo(carrierId: string, isInstant: boolean) {
  const normalized = carrierId.trim().toLowerCase();
  if (normalized === GRAB_CARRIER) {
    return (
      <span className={quickIconTile} aria-hidden="true">
        <Image src="/grab-logo.webp" alt="" width={256} height={256} unoptimized className="h-5 w-full object-contain" />
      </span>
    );
  }
  if (normalized === "spx" || normalized.includes("spx")) {
    return (
      <span className={quickIconTile} aria-hidden="true">
        <Image src="/spx-express-logo.svg" alt="" width={75} height={30} unoptimized className="h-3 w-full object-contain" />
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
  ref, item, productSlug, stock, currency, signedIn, confirmationId, cartAction, offerDetails, deliveryDetails, addressOpen, onAddressOpenChange,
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
  const [pinEditor, setPinEditor] = useState<{ destination: string; carrierId?: string }>();
  const [payment, setPayment] = useState<QuickOrderPayment>("Cash on Delivery");
  const [verificationDialog, setVerificationDialog] = useState<{ request: OrderVerification; open: boolean }>();
  const orderVerification = verificationDialog?.open ? verificationDialog.request : undefined;
  const [returningConfirmation, setReturningConfirmation] = useState<QuickOrderConfirmation>();
  const [confirmationMessage, setConfirmationMessage] = useState<"reviewOrder" | "totalChanged">();
  const [isResumingOrder, startOrderResume] = useTransition();
  const [isOpeningOrder, startOrderNavigation] = useTransition();
  const activeVerification = useRef<OrderVerification>(null);
  const mounted = useRef(false);
  const restoredId = useRef<string>(null);
  const attempt = useRef<{ selection: string; key: string }>(null);
  const submitting = useRef(false);
  const chooseGrabAfterAddress = useRef(false);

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
  const destination = address && deliveryDestination(address);
  const isPinEditorOpen = !!pinEditor && pinEditor.destination === destination;
  const deliveryPin = savedDeliveryPin(address);
  const latitude = deliveryPin?.latitude ?? null;
  const longitude = deliveryPin?.longitude ?? null;
  const location = useMemo(() =>
    address?.name && address.phone && address.address.trim() && address.provinceName.trim() && address.wardName.trim()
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
  const standardCarrier = availableCarriers.find(({ id }) => id !== GRAB_CARRIER);
  const carrier = availableCarriers.find(({ id }) => id === preferredCarrier && (id !== GRAB_CARRIER || deliveryPin))
    ?? standardCarrier
    ?? (deliveryPin ? availableCarriers[0] : undefined);
  const isInstantCarrier = isInstantShipping({ carrier: carrier?.id, serviceType: carrier?.serviceType });
  const pinSave = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: DeliveryPinUpdate; carrierId?: string }) => saveAddress({ id, payload }),
    onMutate: () => queryClient.cancelQueries({ queryKey: addressBookQueryOptions.queryKey }),
    onSuccess: (saved, { carrierId }) => {
      updateSavedAddressCache(queryClient, saved);
      finishPinUpdate(saved, carrierId);
      void queryClient.invalidateQueries({ queryKey: addressBookQueryOptions.queryKey });
    },
  });
  const instantQuoteStreet = address?.address?.trim() ?? "";
  const instantQuoteWard = address?.wardName?.trim() ?? "";
  const instantQuoteProvince = address?.provinceName?.trim() ?? "";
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
      latitude,
      longitude,
      instantQuoteCod,
    ],
    enabled: canShip && isInstantCarrier,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/shipping/instant-quote", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          street: instantQuoteStreet,
          ward: instantQuoteWard,
          province: instantQuoteProvince,
          cod: instantQuoteCod,
          ...deliveryPin,
        }),
      });
      if (!response.ok) throw new Error("Instant quote unavailable");
      return response.json();
    },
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

    const phone = formatVietnamesePhone(selection.address.phone.replace(/\D/g, ""));
    const verification = { id, phone, orderKey: selection.orderKey };
    activeVerification.current = verification;
    setVerificationDialog({ request: verification, open: true });
  }

  function closeOrderVerification(verification: OrderVerification) {
    if (activeVerification.current === verification) {
      activeVerification.current = null;
      clearQuickOrderConfirmation(verification.orderKey);
    }
    setVerificationDialog((current) => current?.request === verification ? { ...current, open: false } : current);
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
      if (response.ok && result?.orderId && result.orderNumber) return { ...result, created: response.status === 201 };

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
      const href = checkoutOrderPath(locale, placedOrder, selection.paymentMethod);
      if (swiftHubEnabled && placedOrder.created) window.location.assign(href);
      else startOrderNavigation(() => router.push(href));
    },
  });

  const isSubmittingOrder = order.isPending || isResumingOrder || isOpeningOrder
    || Boolean(returningConfirmation && (carriers.isFetching || offers.isFetching));
  const canSubmit = shippingFee !== undefined && !orderVerification && !isSubmittingOrder
    && !isPinEditorOpen && !pinSave.isPending
    && !carriers.isError && !carriers.isFetching && !offers.isFetching
    && !isWaitingInstantQuote && !(isInstantCarrier && instantQuote.isFetching);

  const selection = useMemo<Selection | undefined>(() => address && carrier && baseShippingFee !== undefined && total !== undefined
    ? {
      productSlug, variantId: item.variantId, quantity, address: { ...address, latitude, longitude }, carrierId: carrier.id,
      paymentMethod: payment, currency, subtotal, shippingFee: baseShippingFee, total,
    }
    : undefined, [address, baseShippingFee, carrier, currency, item.variantId, latitude, longitude, payment, productSlug, quantity, subtotal, total]);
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
      latitude,
      longitude,
      paymentMethod: payment,
      isCod,
      codAmount: selection.total,
    },
  }, [bogo, carrier, isCod, items, latitude, location, longitude, payment, selection, subtotal]);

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

  function selectCarrier(option: ShippingCarrier) {
    if (!canShip || !address) {
      chooseGrabAfterAddress.current = option.id === GRAB_CARRIER;
      onAddressOpenChange(true);
      return;
    }
    if (option.id === GRAB_CARRIER && !deliveryPin) {
      openPinEditor(address, GRAB_CARRIER);
      return;
    }
    setCarrierChoice({ provinceId: address.provinceId, carrierId: option.id });
  }

  function handleAddressConfirmed(confirmed: AddressPayload) {
    if (!chooseGrabAfterAddress.current) return;
    const { province } = checkoutLocationFromAddress(confirmed);
    if (!getCheckoutCarriers(carriers.data ?? [], province).some(({ id }) => id === GRAB_CARRIER)) return;

    if (savedDeliveryPin(confirmed)) {
      setCarrierChoice({ provinceId: confirmed.provinceId, carrierId: GRAB_CARRIER });
    } else {
      openPinEditor(confirmed, GRAB_CARRIER);
    }
  }

  function openPinEditor(address: AddressPayload, carrierId?: string) {
    pinSave.reset();
    setPinEditor({ destination: deliveryDestination(address), carrierId });
  }

  function finishPinUpdate(updated: AddressPayload, carrierId?: string) {
    if (carrierId) setCarrierChoice({ provinceId: updated.provinceId, carrierId });
    setPinEditor(undefined);
  }

  function confirmPin(update: DeliveryPinUpdate) {
    if (!address || !pinEditor || !isPinEditorOpen || pinSave.isPending) return;
    if (!editDeliveryDraft && savedAddress) {
      pinSave.mutate({ id: savedAddress.id, payload: update, carrierId: pinEditor.carrierId });
      return;
    }

    const updated = { ...address, ...update };
    saveQuickOrderAddress(updated);
    setDeliveryDraft(updated);
    finishPinUpdate(updated, pinEditor.carrierId);
  }

  function handleAddressOpenChange(open: boolean) {
    if (!open) chooseGrabAfterAddress.current = false;
    onAddressOpenChange(open);
  }

  const showQuickOrder = stock > 0 || addressOpen || orderVerification || order.data || order.isPending || order.isError;
  const needsAddress = stock > 0 && !location && !isLoadingSavedAddress && !addressLoadError;
  const isOrderBusy = isSubmittingOrder || Boolean(orderVerification);
  const showPriceBreakdown = total !== undefined || discount > 0;
  const orderHref = order.data && checkoutOrderPath(locale, order.data, order.variables?.selection.paymentMethod);
  const payments: { value: QuickOrderPayment; label: string; subtitle?: string; savings: number }[] = [
    { value: "Cash on Delivery", label: checkout("cod"), subtitle: checkout("codDescription"), savings: codSavings },
  ];
  if (currency === "VND") payments.push({ value: "VNPAY", label: checkout("qrBankTransfer"), savings: qrSavings });

  const quickOrderCard = showQuickOrder && (
    <section
      ref={ref}
      id="quick-order"
      tabIndex={-1}
      aria-labelledby="quick-order-heading"
      aria-busy={isSubmittingOrder}
      inert={isSubmittingOrder || undefined}
      className="grid min-w-0 scroll-mt-3 gap-3 rounded-xl border border-[#e8e8e8] bg-white p-4 lg:scroll-mt-24"
    >
      <header className="flex min-w-0 items-center gap-2 border-b border-border pb-2.5 text-primary">
        <svg viewBox="0 0 32 32" fill="none" className="size-5 shrink-0" aria-hidden="true">
          <path d="M8 10h16a2 2 0 0 1 2 1.7l2.1 14a2 2 0 0 1-2 2.3H5.9a2 2 0 0 1-2-2.3l2.1-14A2 2 0 0 1 8 10Z" stroke="currentColor" strokeWidth="1.8" />
          <path d="M11 12V8a5 5 0 0 1 10 0v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="m17.5 13.5-5.5 6h3.5l-.5 5.5 5.5-6.5H17l.5-5Z" fill="currentColor" />
        </svg>
        <h2 id="quick-order-heading" className="m-0 min-w-0 font-sans text-base leading-tight font-bold tracking-tight text-primary">{t("title")}</h2>
      </header>
      {order.data && orderHref ? (
        <div className="grid gap-3">
          <div role="status" className="flex items-start gap-2 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <p className="m-0 font-semibold">{checkout(order.data.resumed ? "orderResumed" : "orderPlaced")}</p>
              <p className="m-0 break-words text-xs text-muted-foreground">{checkout("orderConfirmationNumber", { number: order.data.orderNumber })}</p>
            </div>
          </div>
          <Button size="sm" className="rounded-[10px]" render={<a href={orderHref} />}>
            {order.variables?.selection.paymentMethod === "VNPAY" ? t("continuePayment") : checkout("viewPlacedOrder")}
          </Button>
        </div>
      ) : (
        <form className="grid min-w-0 gap-3" onSubmit={submit}>
          <fieldset disabled={isOrderBusy} className="grid min-w-0 gap-3">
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
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pb-1">
                <h3 id="quick-order-address-heading" className={quickSectionHeading}>{t("shippingAddress")}</h3>
                {address && !isLoadingSavedAddress && !addressLoadError && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {deliveryPin && (
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => openPinEditor(address, carrier?.id)}
                        className={quickAddressAction}
                      >
                        <MapPin className="size-3" aria-hidden="true" />
                        {t("editPin")}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => onAddressOpenChange(true)}
                      className={quickAddressAction}
                    >
                      <Pencil className="size-3" aria-hidden="true" />
                      {t("changeAddress")}
                    </button>
                  </div>
                )}
              </div>
              {isLoadingSavedAddress ? (
                <div role="status" className="grid min-h-9 content-center gap-1.5 motion-safe:animate-pulse">
                  <span className="sr-only">{t("loadingAddresses")}</span>
                  <span aria-hidden="true" className="h-2.5 w-1/3 rounded-sm bg-muted" />
                  <span aria-hidden="true" className="h-2.5 w-2/3 rounded-sm bg-muted" />
                </div>
              ) : addressLoadError ? (
                <p role="alert" className="m-0 py-1.5 text-xs text-destructive">
                  {t("addressesError")}{" "}
                  <button type="button" className="font-medium underline" onClick={() => void addresses.refetch()}>{checkout("retryBundlePrices")}</button>
                </p>
              ) : (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => onAddressOpenChange(true)}
                  className="flex min-h-9 w-full min-w-0 items-center gap-2 rounded-md py-1 text-left transition-colors hover:bg-(--pdp-option-tint) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    {address ? (
                      <>
                        <span className="flex min-w-0 items-baseline gap-1.5 text-[13px] leading-tight">
                          <span className="min-w-0 truncate font-semibold capitalize text-foreground" title={address.name}>{address.name}</span>
                          {address.name && address.phone && <span className="text-muted-foreground" aria-hidden="true">·</span>}
                          <span className="shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">{address.phone}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs leading-tight text-muted-foreground" title={addressLine}>{addressLine}</span>
                        {!location && <span className="block text-[11px] text-destructive">{t("completeAddress")}</span>}
                      </>
                    ) : (
                      <span className="text-xs font-semibold text-primary">{t(editDeliveryDraft ? "enterAddress" : "chooseAddress")}</span>
                    )}
                  </span>
                  <ChevronRight className={cn("size-3.5 shrink-0", needsAddress ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Shipping Carrier — always shows all available providers */}
            <div className="min-w-0 empty:hidden">
              <div className="pb-1">
                <h3 className={quickSectionHeading}>{t("shipping")}</h3>
              </div>
              <div className="space-y-1">
                {carriers.isLoading ? (
                  <div className="h-12 rounded-lg bg-muted/70 motion-safe:animate-pulse" />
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
                    const needsGrabPin = option.id === GRAB_CARRIER && !deliveryPin;
                    const service = checkout(isInstantOption ? "shippingInstant" : option.serviceType === 3 ? "shippingEconomy" : "shippingStandard");
                    const estimate = option.estimatedDelivery === "1-3 business days"
                      ? checkout("shippingStandardEstimate")
                      : option.estimatedDelivery;
                    const optionDetails = [service, estimate, option.operatingHoursLabel].filter(Boolean).join(" · ");
                    const optionBaseFee = isInstantOption && isSelected
                      ? (instantQuote.data?.cheapestFee ?? option.quickOrderFee)
                      : option.quickOrderFee;
                    const showInstantLoading = isInstantOption && isSelected && instantQuote.isPending;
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
                        aria-haspopup={!canShip || needsGrabPin ? "dialog" : undefined}
                        onClick={() => selectCarrier(option)}
                        className={cn(
                          quickOption,
                          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                          isSelected ? quickSelectedOption : "hover:bg-muted/55",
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
                            <span className="text-[13px] leading-tight font-semibold text-foreground wrap-anywhere">{option.name}</span>
                            {option.id === GRAB_CARRIER && (
                              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] leading-tight font-semibold text-primary">
                                {checkout("shippingRecommended")}
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block truncate text-xs leading-tight text-muted-foreground" title={optionDetails}>{optionDetails}</span>
                        </span>
                        <span className="shrink-0 text-right text-[13px] font-bold whitespace-nowrap tabular-nums">
                          {needsGrabPin && canShip ? (
                            <span className="text-xs font-semibold text-primary">{t("chooseGrabPin")}</span>
                          ) : isInstantOption && !isSelected ? (
                            <span className="text-muted-foreground">—</span>
                          ) : showInstantLoading ? (
                            <span role="status">
                              <span className="sr-only">{t("loadingShippingQuote")}</span>
                              <span className="inline-block h-4 w-14 rounded bg-muted align-middle motion-safe:animate-pulse" aria-hidden="true" />
                            </span>
                          ) : optionEffectiveFee === 0 ? (
                            <span className="inline-flex items-baseline gap-x-1.5 max-[360px]:flex-col max-[360px]:items-end">
                              {optionBaseFee > 0 && (
                                <del className="text-[11px] font-normal text-muted-foreground">{price(optionBaseFee)}</del>
                              )}
                              <span className="text-primary">{checkout("free")}</span>
                            </span>
                          ) : optionAutoShipping.discount > 0 ? (
                            <span className="inline-flex items-baseline gap-x-1.5 max-[360px]:flex-col max-[360px]:items-end">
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
                <legend className={cn(quickSectionHeading, "pb-1")}>{checkout("paymentMethod")}</legend>
                <div className="space-y-1">
                  {payments.map(({ value, label, subtitle, savings }) => {
                    const isSelected = payment === value;
                    return (
                      <label
                        key={value}
                        data-pdp-vietqr={value === "VNPAY" ? "" : undefined}
                        className={cn(
                          quickOption,
                          "relative cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                          isSelected ? quickSelectedOption : "hover:bg-muted/55",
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
                          <span className="block text-sm leading-snug font-semibold text-foreground wrap-anywhere">
                            {label}
                          </span>
                          {savings > 0 ? (
                            <span id={`quick-order-savings-${value === "VNPAY" ? "qr" : "cod"}`} className="mt-0.5 block text-[11px] leading-snug font-semibold text-primary">
                              {checkout("paymentOptionSavings", { amount: price(savings) })}
                            </span>
                          ) : subtitle ? (
                            <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{subtitle}</span>
                          ) : null}
                        </span>
                        {value === "VNPAY" && (
                          <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 max-[360px]:max-w-11">
                            <Image src="/vietqr-logo.png" alt="VietQR" width={52} height={18} unoptimized className="h-3 w-auto object-contain sm:h-3.5" />
                            <Image src="/napas-logo.webp" alt="NAPAS" width={56} height={15} unoptimized className="h-2.5 w-auto object-contain sm:h-3" />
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

          <div className="grid gap-2.5 border-t border-border pt-2.5">
            <dl className="m-0 grid gap-2 text-sm tabular-nums" aria-live="polite">
              {showPriceBreakdown && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted-foreground">{total === undefined ? checkout("itemsTotal") : t("estimatedSubtotal")}</dt>
                  <dd className="m-0 shrink-0 font-semibold text-foreground">{price(subtotal)}</dd>
                </div>
              )}
              {shippingFee !== undefined && total !== undefined && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted-foreground">
                    {checkout("deliveryCharge")}
                    {carrier ? ` (${carrier.name})` : ""}
                  </dt>
                  <dd className="m-0 shrink-0 font-semibold">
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
                  <dt className="text-muted-foreground">{getBogoReward(appliedBogo?.benefit) ? deals("rewardDiscount") : deals("bogo")}</dt>
                  <dd className="m-0 shrink-0 font-bold text-primary">−{price(bogo)}</dd>
                </div>
              )}
              {(isCod ? codSavings : qrSavings) > 0 && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted-foreground">{checkout(isCod ? "codDiscount" : "vietQrDiscount")}</dt>
                  <dd className="m-0 shrink-0 font-bold text-primary">−{price(isCod ? codSavings : qrSavings)}</dd>
                </div>
              )}
              <div className={cn(
                "flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1",
                showPriceBreakdown && "mt-0.5 border-t border-border pt-2.5",
              )}>
                <dt className="text-[15px] font-bold text-foreground">{total === undefined ? t("estimatedSubtotal") : checkout("grandTotal")}</dt>
                <dd className="m-0 text-2xl leading-tight font-bold tracking-tight text-primary tabular-nums sm:text-[28px]">{price(total ?? estimatedSubtotal)}</dd>
              </div>
            </dl>
            {!canShip && <p className="m-0 text-xs text-muted-foreground">{t("shippingByAddress")}</p>}
            {canShip && isInstantCarrier && instantQuote.isError && (
              <p role="status" className="m-0 text-xs text-muted-foreground">{t("estimatedShippingQuote")}</p>
            )}
            {confirmationMessage && <p role="status" className="m-0 text-xs text-primary">{t(confirmationMessage)}</p>}
            {order.isError && <p role="alert" className="m-0 text-xs text-destructive">{order.error.message}</p>}
            <Button
              type={needsAddress ? "button" : "submit"}
              onClick={needsAddress ? () => onAddressOpenChange(true) : undefined}
              disabled={isSubmittingOrder || Boolean(orderVerification) || (!needsAddress && (!canSubmit || !payload))}
              aria-haspopup={needsAddress || !authenticated ? "dialog" : undefined}
              className="h-auto min-h-12 w-full gap-2.5 rounded-xl px-4 py-3 text-center text-base leading-snug font-bold tracking-normal shadow-none hover:shadow-none"
            >
              {needsAddress ? t("addAddressToOrder") : t("placeOrder")}
              <ArrowRight className="size-[18px] shrink-0" aria-hidden="true" />
            </Button>
          </div>
        </form>
      )}

      {verificationDialog && (
        <ZaloLoginDialog
          key={verificationDialog.request.phone}
          open={verificationDialog.open}
          orderConfirmation={{ phone: verificationDialog.request.phone }}
          onOpenChange={(open) => { if (!open) closeOrderVerification(verificationDialog.request); }}
          onSuccess={() => resumeVerifiedOrder(verificationDialog.request)}
        />
      )}

      {addressOpen && !order.data && (editDeliveryDraft ? (
        <AddressBookModal
          isOpen
          showMap={false}
          enableAddressAutocomplete={false}
          onOpenChange={handleAddressOpenChange}
          draft={{ value: deliveryDraft, onConfirm: (address) => {
            saveQuickOrderAddress(address);
            setDeliveryDraft(address);
            setPreferTemporaryAddress(true);
            handleAddressConfirmed(address);
          } }}
        />
      ) : (
        <AddressBookModal
          isOpen
          showMap={false}
          enableAddressAutocomplete={false}
          onOpenChange={handleAddressOpenChange}
          selectedAddressId={savedAddress?.id}
          onSelectAddress={(selected) => {
            setAddressId(selected.id);
            handleAddressConfirmed(selected);
          }}
        />
      ))}
      {!addressOpen && !order.data && address && pinEditor && isPinEditorOpen && (
        <QuickOrderPinDialog
          address={address}
          initialPin={deliveryPin}
          forGrab={pinEditor.carrierId === GRAB_CARRIER}
          isSaving={pinSave.isPending}
          saveFailed={pinSave.isError}
          onClose={() => setPinEditor(undefined)}
          onConfirm={confirmPin}
        />
      )}
    </section>
  );

  return (
    <>
      {stock > 0 && !order.data && (
        <div role="group" aria-label={t("quantity")} className="flex items-center justify-between gap-2.5">
          <span aria-hidden="true" className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold text-foreground">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <Package className="size-4" strokeWidth={1.8} />
            </span>
            {t("quantity")}
          </span>
          <div className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-(--pdp-option-tint) p-0.5">
            <button
              type="button"
              disabled={isOrderBusy || quantity <= 1}
              aria-label={t("decreaseQuantity")}
              onClick={() => setQuantityChoice({ variantId: item.variantId, quantity: quantity - 1 })}
              className={cn(quickQuantityButton, "bg-primary/10 text-primary enabled:hover:bg-primary/20")}
            >
              <Minus className="size-3.5" aria-hidden="true" />
            </button>
            <output className="min-w-5 text-center text-sm font-semibold tabular-nums text-foreground">{quantity}</output>
            <button
              type="button"
              disabled={isOrderBusy || quantity >= stock}
              aria-label={t("increaseQuantity")}
              onClick={() => setQuantityChoice({ variantId: item.variantId, quantity: quantity + 1 })}
              className={cn(quickQuantityButton, "bg-primary text-primary-foreground enabled:hover:bg-primary-hover")}
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      {quickOrderCard && (
        <div className="relative isolate min-w-0">
          {quickOrderCard}
          <div
            role="status"
            aria-atomic="true"
            className={cn(
              "absolute inset-0 z-10 grid place-items-center rounded-xl bg-white/70 px-3 motion-safe:transition-opacity motion-safe:duration-200",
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
      <div inert={isSubmittingOrder || undefined} className="grid min-w-0 gap-3">
        {cartAction}
        {offerDetails}
        {!showQuickOrder && <ProductDeliveryDetails {...deliveryDetails} />}
      </div>
      <ProductPurchaseAssurances {...deliveryDetails} />
    </>
  );
}
