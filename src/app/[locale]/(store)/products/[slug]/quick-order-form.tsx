"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, Check, ChevronRight, LoaderCircle, MapPin, Minus, Plus, Zap } from "lucide-react";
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
import { getCheckoutCarriers, shippingCarriersQueryOptions } from "@/lib/shipping/storefront-carriers";
import { cn, formatPrice } from "@/lib/utils";
import { checkoutPaymentPath } from "@/lib/vietqr-checkout-navigation";
import { getBogoDiscount } from "@/lib/voucher/bogo";
import { cartVouchersQueryOptions } from "@/lib/voucher/cart-vouchers";
import { getAutomaticPaymentDiscount } from "@/lib/voucher/payment-discount";
import { getAutomaticShippingDiscount } from "@/lib/voucher/shipping-discount";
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

type PlacedOrder = { orderId: string; orderNumber: string };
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

function orderDestination(locale: string, orderId: string, paymentMethod?: QuickOrderPayment) {
  return paymentMethod === "VNPAY"
    ? checkoutPaymentPath(locale, orderId)
    : `/${locale}/account/orders/${encodeURIComponent(orderId)}`;
}

export function QuickOrderForm({
  item, productSlug, stock, currency, signedIn, confirmationId, cartAction, offerDetails, deliveryDetails, addressOpen, onAddressOpenChange,
}: Props) {
  const t = useTranslations("Product.quickOrder");
  const checkout = useTranslations("Checkout");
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
  const carriers = useQuery({ ...shippingCarriersQueryOptions, enabled: canShip });
  const availableCarriers = getCheckoutCarriers(carriers.data ?? [], location?.province)
    .filter(({ isAvailableNow }) => isAvailableNow !== false);
  const preferredCarrier = carrierChoice?.provinceId === address?.provinceId ? carrierChoice?.carrierId : undefined;
  const carrier = availableCarriers.find(({ id }) => id === preferredCarrier) ?? availableCarriers[0];
  const baseShippingFee = canShip ? carrier?.quickOrderFee : undefined;

  const voucherOptions = cartVouchersQueryOptions([item.variantId]);
  const offers = useQuery({ ...voucherOptions, enabled: stock > 0, refetchInterval: false });
  const eligibleOffers = offers.data ?? [];
  const automaticShipping = baseShippingFee !== undefined
    ? getAutomaticShippingDiscount(eligibleOffers, { subtotal, shippingFee: baseShippingFee })
    : { discount: 0 };
  const shippingFee = baseShippingFee !== undefined
    ? Math.max(0, baseShippingFee - automaticShipping.discount)
    : undefined;
  const bogo = getBogoDiscount(eligibleOffers, items, subtotal);
  const discountSubtotal = { subtotal, remainingSubtotal: subtotal - bogo };
  const codSavings = getAutomaticPaymentDiscount(eligibleOffers, { ...discountSubtotal, method: "cod" });
  const qrSavings = getAutomaticPaymentDiscount(eligibleOffers, { ...discountSubtotal, method: "online" });
  const discount = bogo + (isCod ? codSavings : qrSavings);
  const estimatedSubtotal = Math.max(0, subtotal - discount);
  const total = shippingFee !== undefined && offers.isSuccess ? estimatedSubtotal + shippingFee : undefined;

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
    onSuccess: ({ orderId }, { selection }) => {
      clearQuickOrderConfirmation(selection.orderKey);
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: productActivityQueryOptions(productSlug).queryKey });
      if (!mounted.current) return;

      if (confirmationId) {
        const url = new URL(window.location.href);
        url.searchParams.delete("quickOrder");
        window.history.replaceState(null, "", url);
      }
      startOrderNavigation(() => router.push(orderDestination(locale, orderId, selection.paymentMethod)));
    },
  });

  const isSubmittingOrder = order.isPending || isResumingOrder || isOpeningOrder
    || Boolean(returningConfirmation && (carriers.isFetching || offers.isFetching));
  const canSubmit = shippingFee !== undefined && !orderVerification && !isSubmittingOrder
    && !carriers.isError && !carriers.isFetching && !offers.isFetching;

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
      paymentMethod: payment,
      isCod,
      codAmount: selection.total,
    },
  }, [bogo, carrier, isCod, items, location, payment, selection, subtotal]);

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
  const orderHref = order.data && orderDestination(locale, order.data.orderId, order.variables?.selection.paymentMethod);
  const payments: { value: QuickOrderPayment; label: string; savings: number }[] = [
    { value: "Cash on Delivery", label: t("cashOnDelivery"), savings: codSavings },
  ];
  if (currency === "VND") payments.push({ value: "VNPAY", label: "VietQR", savings: qrSavings });

  const quickOrderCard = showQuickOrder && (
    <section
      id="quick-order"
      tabIndex={-1}
      aria-labelledby="quick-order-heading"
      aria-busy={isSubmittingOrder}
      inert={isSubmittingOrder || undefined}
      className="grid min-w-0 scroll-mt-24 gap-3 rounded-[1.25rem] border border-[#EEE2E0] bg-white px-3.5 pb-3.5 shadow-[0_6px_20px_-8px_rgba(74,21,33,0.24)]"
    >
      <header className="-mx-3.5 flex items-center gap-2.5 border-b border-[#EEE2E0] px-3.5 py-3">
        <Zap className="size-6 shrink-0 text-primary" strokeWidth={1.8} aria-hidden="true" />
        <div className="min-w-0">
          <h2 id="quick-order-heading" className="m-0 font-sans text-xl leading-tight font-bold tracking-tight text-primary">{t("title")}</h2>
          <p className="m-0 mt-0.5 text-xs leading-snug text-muted-foreground">{t("subtitle")}</p>
        </div>
      </header>
      {order.data && orderHref ? (
        <div className="grid gap-3">
          <div role="status" className="flex items-start gap-2 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <p className="m-0 font-semibold">{checkout("orderPlaced")}</p>
              <p className="m-0 break-words text-muted-foreground">{checkout("orderConfirmationNumber", { number: order.data.orderNumber })}</p>
            </div>
          </div>
          <Button size="sm" className="rounded-xl" render={<Link href={orderHref} prefetch={false} />}>
            {order.variables?.selection.paymentMethod === "VNPAY" ? t("continuePayment") : checkout("viewPlacedOrder")}
          </Button>
        </div>
      ) : (
        <form className="grid min-w-0 gap-3" onSubmit={submit}>
          <fieldset disabled={isSubmittingOrder || Boolean(orderVerification)} className="grid min-w-0 gap-3">
            <div className="flex items-center gap-2.5">
              {item.image && (
                <Image src={item.image} alt="" width={48} height={48} unoptimized className="size-11 shrink-0 rounded-xl border border-[#EEE2E0] bg-[#FAF2F0] object-cover sm:size-12" />
              )}
              <div className="min-w-0 flex-1 text-sm">
                <p className="m-0 leading-snug font-semibold break-words">{item.variantName || item.productName}</p>
                <p className="m-0 text-xs tabular-nums text-muted-foreground">{price(item.price)}</p>
              </div>
              <div role="group" aria-label={t("quantity")} className="flex shrink-0 items-center rounded-xl border border-[#E8D9D7] bg-white">
                <Button type="button" variant="ghost" size="icon-sm" className="w-8 rounded-l-xl rounded-r-none" disabled={quantity <= 1} aria-label={t("decreaseQuantity")} onClick={() => setQuantityChoice({ variantId: item.variantId, quantity: quantity - 1 })}>
                  <Minus className="size-4 text-primary" aria-hidden="true" />
                </Button>
                <output className="grid min-h-10 min-w-6 place-items-center text-sm font-semibold tabular-nums">{quantity}</output>
                <Button type="button" variant="ghost" size="icon-sm" className="w-8 rounded-l-none rounded-r-xl" disabled={quantity >= stock} aria-label={t("increaseQuantity")} onClick={() => setQuantityChoice({ variantId: item.variantId, quantity: quantity + 1 })}>
                  <Plus className="size-4 text-primary" aria-hidden="true" />
                </Button>
              </div>
            </div>

            <div role="group" aria-labelledby="quick-order-address-heading" className="grid gap-1.5">
              <h3 id="quick-order-address-heading" className="m-0 font-sans text-sm leading-tight font-semibold">{t("shippingAddress")}</h3>
              {isLoadingSavedAddress ? (
                <div role="status" className="grid min-h-14 content-center gap-2 rounded-xl bg-[#FAF2F0] p-2.5 motion-safe:animate-pulse">
                  <span className="sr-only">{t("loadingAddresses")}</span>
                  <span aria-hidden="true" className="h-2.5 w-1/3 rounded-sm bg-border" />
                  <span aria-hidden="true" className="h-2.5 w-2/3 rounded-sm bg-border" />
                </div>
              ) : addressLoadError ? (
                <p role="alert" className="m-0 text-sm text-destructive">
                  {t("addressesError")}{" "}
                  <button type="button" className="font-medium underline" onClick={() => void addresses.refetch()}>{checkout("retryBundlePrices")}</button>
                </p>
              ) : (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => onAddressOpenChange(true)}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-xl border bg-[#FAF2F0] px-2.5 py-2 text-left text-sm font-medium hover:border-primary/55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    needsAddress ? "border-primary/35" : "border-transparent",
                  )}
                >
                  <MapPin className="size-5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    {address ? (
                      <>
                        <span className="flex flex-wrap items-baseline gap-x-1.5 leading-snug font-semibold">
                          <span className="min-w-0 break-words">{address.name}</span>
                          <span className="whitespace-nowrap tabular-nums"><span className="mr-1.5 text-muted-foreground" aria-hidden="true">·</span>{address.phone}</span>
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug break-words text-muted-foreground">{addressLine}</span>
                        {!location && <span className="block text-xs text-destructive">{t("completeAddress")}</span>}
                      </>
                    ) : t(editDeliveryDraft ? "enterAddress" : "chooseAddress")}
                  </span>
                  <span className="flex shrink-0 items-center gap-0.5 text-xs text-primary">
                    {address && t("changeAddress")}
                    <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
                  </span>
                </button>
              )}
              {savedAddress && deliveryDraft && (
                <button type="button" onClick={() => setPreferTemporaryAddress((current) => !current)}
                  className="min-h-8 justify-self-start text-xs font-medium text-primary underline-offset-4 hover:underline">
                  {t(preferTemporaryAddress ? "useSavedAddress" : "useTemporaryAddress")}
                </button>
              )}
            </div>

            <div className="grid gap-1.5 empty:hidden">
              <ProductDeliveryDetails
                {...deliveryDetails}
                insideQuickOrder
                selectedCarrier={canShip ? carrier : undefined}
                freeShipping={!carriers.isError && !carriers.isFetching && offers.isSuccess && shippingFee === 0}
                carrierSelection={canShip && address && availableCarriers.length > 1 ? {
                  options: availableCarriers,
                  onSelect: (carrierId) => setCarrierChoice({ provinceId: address.provinceId, carrierId }),
                } : undefined}
              />
              {canShip && !carriers.isError && !carriers.isLoading && !carrier && (
                <p role="status" className="m-0 text-xs text-muted-foreground">{checkout("shippingCarriersEmpty")}</p>
              )}
            </div>

            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-sm font-semibold">{t("payment")}</legend>
              <div className={currency === "VND" ? "grid grid-cols-2 gap-2" : "grid"}>
                {payments.map(({ value, label, savings }) => (
                  <label key={value} data-pdp-vietqr={value === "VNPAY" ? "" : undefined}
                    className="relative flex min-h-14 min-w-0 cursor-pointer items-center gap-1 rounded-xl border border-[#E8D9D7] px-2 py-2 pr-6 transition-colors has-checked:border-primary has-checked:bg-[#FCF2F3] has-checked:ring-1 has-checked:ring-primary has-checked:ring-inset has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary">
                    <input type="radio" name="quick-order-payment" value={value} checked={payment === value}
                      onChange={() => setPayment(value)} aria-label={label}
                      aria-describedby={savings > 0 ? `quick-order-savings-${value === "VNPAY" ? "qr" : "cod"}` : undefined}
                      className="absolute right-1.5 size-4 cursor-pointer opacity-0" />
                    <span aria-hidden="true" className={cn(
                      "pointer-events-none absolute right-1.5 grid size-4 place-items-center rounded-full border",
                      payment === value ? "border-primary bg-primary text-primary-foreground" : "border-[#A99B9A] bg-white",
                    )}>
                      {payment === value && <Check className="size-2.5" strokeWidth={3} />}
                    </span>
                    {value === "Cash on Delivery" && <Banknote className="size-3.5 shrink-0 text-primary" aria-hidden="true" />}
                    <span className="grid min-w-0 flex-1 gap-1">
                      {value === "VNPAY" ? (
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Image src="/vietqr-logo.png" alt="VietQR" width={52} height={18} unoptimized className="h-auto w-[min(45%,3.25rem)] object-contain" />
                          <Image src="/napas-logo.webp" alt="NAPAS" width={56} height={15} unoptimized className="h-auto w-[min(45%,3.5rem)] object-contain" />
                        </span>
                      ) : (
                        <span className="text-xs leading-snug font-semibold sm:text-sm">{label}</span>
                      )}
                      {savings > 0 && (
                        <span id={`quick-order-savings-${value === "VNPAY" ? "qr" : "cod"}`} className="w-fit max-w-full rounded-md bg-[#FCE3DA] px-1.5 py-0.5 text-[11px] leading-tight font-semibold text-[#8B3524]">
                          {checkout("paymentOptionSavings", { amount: price(savings) })}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </fieldset>

          {canShip && offers.isLoading && <p role="status" className="m-0 text-xs text-muted-foreground">{checkout("loadingPaymentOffers")}</p>}
          {canShip && offers.isError && (
            <p role="alert" className="m-0 text-xs text-destructive">
              {checkout("paymentOffersUnavailable")}{" "}
              <button type="button" className="font-medium underline" onClick={() => void offers.refetch()}>{checkout("retryBundlePrices")}</button>
            </p>
          )}
          <dl className="m-0 grid gap-1 text-sm tabular-nums" aria-live="polite">
            {(total !== undefined || discount > 0) && (
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-muted-foreground">{total === undefined ? checkout("itemsTotal") : t("estimatedSubtotal")}</dt>
                <dd className="m-0 shrink-0">{price(subtotal)}</dd>
              </div>
            )}
            {shippingFee !== undefined && total !== undefined && (
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-muted-foreground">{checkout("deliveryCharge")}</dt>
                <dd className="m-0 shrink-0">
                  {shippingFee === 0 ? <span className="font-medium text-primary">{checkout("free")}</span> : price(shippingFee)}
                </dd>
              </div>
            )}
            {discount > 0 && (
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-muted-foreground">{checkout("discount")}</dt>
                <dd className="m-0 shrink-0 text-primary">{price(-discount)}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-2 border-t border-[#EEE2E0] pt-2">
              <dt className="font-semibold">{total === undefined ? t("estimatedSubtotal") : checkout("grandTotal")}</dt>
              <dd className="m-0 shrink-0 whitespace-nowrap text-xl leading-tight font-bold text-primary">{price(total ?? estimatedSubtotal)}</dd>
            </div>
          </dl>
          {!canShip && <p className="m-0 -mt-2 text-xs text-muted-foreground">{t("shippingByAddress")}</p>}
          {confirmationMessage && <p role="status" className="m-0 text-sm text-primary">{t(confirmationMessage)}</p>}
          {order.isError && <p role="alert" className="m-0 text-sm text-destructive">{order.error.message}</p>}
          <Button
            type={needsAddress ? "button" : "submit"}
            onClick={needsAddress ? () => onAddressOpenChange(true) : undefined}
            disabled={isSubmittingOrder || Boolean(orderVerification) || (!needsAddress && (!canSubmit || !payload))}
            aria-haspopup={needsAddress || !authenticated ? "dialog" : undefined}
            className="h-auto min-h-12 w-full gap-2 rounded-xl px-3 py-2 text-center text-base font-semibold tracking-normal"
          >
            {needsAddress ? t("addAddressToOrder") : checkout("placeOrder")}
          </Button>
        </form>
      )}

      {cartAction}
      {offerDetails}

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
          showMap={false}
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
          showMap={false}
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
              "absolute inset-0 z-10 grid place-items-center rounded-[1.25rem] bg-background/65 px-3 motion-safe:transition-opacity motion-safe:duration-200",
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
