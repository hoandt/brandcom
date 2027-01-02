"use client";

import { ArrowRight, Check, Copy, MapPin, Package, Truck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { isPendingVietQrOrder, useStorefrontOrder } from "@/lib/storefront-order-query";
import { cn, formatPrice } from "@/lib/utils";
import { PaymentSupportButton } from "./payment-support-button";
import { VietQrPayment, VietQrPaymentSkeleton } from "./vietqr-payment";
import { VietQrPaidReceipt } from "./vietqr-paid-receipt";
import { useBankCheckoutRecovery } from "./use-bank-checkout-recovery";

export function CheckoutVietQrOrder({ id, resumed = false }: { id: string; resumed?: boolean }) {
  useBankCheckoutRecovery(id);
  const t = useTranslations("Checkout");
  const account = useTranslations("Account");
  const locale = useLocale();
  const query = useStorefrontOrder(id);
  const order = query.data?.order;
  const details = query.data?.vietQr ?? null;
  const payment = useRef<HTMLElement>(null);
  const [copiedOrderNumber, setCopiedOrderNumber] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const paid = order?.paymentStatus === "PAID" && order.orderStatus !== "CANCELLED";
  const pending = isPendingVietQrOrder(order);
  const showOrderNumber = order && !paid && (!pending || order.orderNumber !== details?.transferContent);
  const orderHref = `/${locale}/account/orders/${encodeURIComponent(id)}`;
  const price = (amount: string | number) => formatPrice(Number(amount), locale, "VND");

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  useEffect(() => {
    if (query.isPending) return;
    payment.current?.focus({ preventScroll: true });
    payment.current?.scrollIntoView({ block: "start" });
  }, [id, query.isPending]);

  async function copyOrderNumber() {
    if (!order?.orderNumber) return;
    try {
      await navigator.clipboard.writeText(order.orderNumber);
      clearTimeout(copyTimer.current);
      setCopiedOrderNumber(true);
      copyTimer.current = setTimeout(() => setCopiedOrderNumber(false), 1800);
    } catch {
      setCopiedOrderNumber(false);
    }
  }

  return (
    <div className="min-h-[65dvh] bg-background">
      <div className="mx-auto w-full max-w-[68rem] px-2 py-2.5 sm:px-6 sm:py-6">
        <section
          ref={payment}
          id="checkout-payment"
          aria-label={t("paymentMethod")}
          tabIndex={-1}
          className="overflow-hidden rounded-sm border border-border/80 bg-card outline-none scroll-mt-24"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-3 py-3 sm:px-5">
            <div className="min-w-0 space-y-1">
              <h1 className="m-0 font-sans text-base font-semibold leading-tight text-foreground sm:text-lg">
                {order ? t(resumed ? "orderResumed" : "orderPlaced") : account("orderVietQrOrderTitle")}
              </h1>
              {showOrderNumber && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="select-text wrap-anywhere font-mono">
                    {t("orderConfirmationNumber", { number: order.orderNumber })}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyOrderNumber()}
                    aria-label={account("orderVietQrCopy", { field: order.orderNumber })}
                    className={cn("inline-flex size-7 items-center justify-center rounded-sm hover:bg-muted", copiedOrderNumber && "text-primary")}
                  >
                    {copiedOrderNumber ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                  </button>
                </div>
              )}
            </div>

            {order && (
              <Link href={orderHref} prefetch={false} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                {t("viewPlacedOrder")}
                <ArrowRight className="size-3.5 shrink-0" aria-hidden />
              </Link>
            )}
          </header>

          <div className="min-w-0 px-3 py-3 sm:px-5 sm:py-4">
            {order && query.isRefetchError && (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <p role="alert" className="m-0 text-xs text-destructive">{account("orderLoadError")}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}>
                  {account("orderRetry")}
                </Button>
              </div>
            )}

            {query.isPending ? (
              <VietQrPaymentSkeleton />
            ) : !order ? (
              <div>
                <p role="alert" className="mb-2 text-sm text-destructive">
                  {account(query.isError ? "orderLoadError" : "orderNotFound")}
                </p>
                {query.isError && (
                  <Button type="button" variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>
                    {account("orderRetry")}
                  </Button>
                )}
              </div>
            ) : pending ? (
              <VietQrPayment
                key={order.id}
                orderNumber={order.orderNumber}
                orderId={order.id}
                details={details}
                orderCreatedAt={order.createdAt}
                transferReportedAt={order.transferReportedAt}
                className="border-0 p-0 sm:p-0"
                supportAction={<PaymentSupportButton showZalo variant="inline" />}
              />
            ) : paid ? (
              <VietQrPaidReceipt amount={Number(order.totalAmount)} orderNumber={order.orderNumber} />
            ) : (
              <p role="status" className="m-0 rounded-sm bg-muted px-3 py-2.5 text-sm font-semibold">
                {account(order.orderStatus === "CANCELLED" ? "statusCancelled" : order.paymentStatus === "REFUNDED" ? "orderRefunded" : "orderUnpaid")}
              </p>
            )}
          </div>

          {order && (
            <div className="min-w-0 space-y-4 border-t border-border/70 px-3 py-4 sm:px-5">
              {/* Order items */}
              <div>
                <h2 className="m-0 mb-2.5 flex items-center gap-1.5 font-sans text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground/70">
                  <Package className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{account("orderItems")}</span>
                </h2>
                <ul className="m-0 list-none divide-y divide-border/50 p-0">
                  {(order.items ?? []).map((item) => {
                    const image = query.data?.variantMap?.[item.variantId]?.product?.images?.[0]?.url;
                    return (
                      <li key={item.id} className="flex min-w-0 items-center gap-3 py-2 first:pt-0 last:pb-0">
                        <span className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-sm border border-border bg-muted">
                          {image ? (
                            <Image src={image} alt="" fill sizes="48px" className="object-cover" />
                          ) : (
                            <Package className="size-4 text-muted-foreground" aria-hidden />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="m-0 break-words text-sm font-medium text-foreground">{item.productName}</p>
                          <p className="m-0 mt-0.5 break-words text-xs text-muted-foreground">
                            {item.variantName && `${item.variantName} · `}×{item.quantity}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                          {price(Number(item.price) * item.quantity)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Shipping & Bill details side-by-side inside the same surface */}
              <div className="grid gap-4 border-t border-border/60 pt-4 sm:grid-cols-2 sm:gap-5">
                <div className="space-y-2.5 sm:space-y-3">
                  <div>
                    <h3 className="m-0 mb-1.5 flex items-center gap-1.5 font-sans text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground/70">
                      <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{account("shippingAddress")}</span>
                    </h3>
                    <address className="m-0 text-xs leading-relaxed not-italic text-muted-foreground">
                      <p className="m-0 font-medium text-foreground"><span className="capitalize">{order.customerName}</span> · {order.customerPhone}</p>
                      <p className="m-0 mt-0.5">{[order.address, order.ward, order.district, order.province].filter(Boolean).join(", ")}</p>
                    </address>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <Truck className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{order.shippingCarrier || t("shippingCarrier")}</span>
                    </span>
                    <span className={cn("font-medium tabular-nums", Number(order.shippingFee) === 0 ? "text-primary" : "text-foreground")}>
                      {Number(order.shippingFee) === 0 ? t("free") : price(order.shippingFee)}
                    </span>
                  </div>
                </div>

                <div className="border-t border-border/50 pt-3 sm:border-t-0 sm:pt-0">
                  <h3 className="m-0 mb-1.5 font-sans text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground/70">
                    {t("billDetails")}
                  </h3>
                  <dl className="m-0 space-y-1.5 text-xs tabular-nums">
                    <div className="flex justify-between gap-2 text-muted-foreground">
                      <dt>{t("itemsTotal")}</dt>
                      <dd className="m-0 text-foreground">{price(order.subtotal)}</dd>
                    </div>
                    <div className="flex justify-between gap-2 text-muted-foreground">
                      <dt>{t("deliveryCharge")}</dt>
                      <dd className={cn("m-0", Number(order.shippingFee) === 0 ? "font-medium text-primary" : "text-foreground")}>
                        {Number(order.shippingFee) === 0 ? t("free") : price(order.shippingFee)}
                      </dd>
                    </div>
                    {Number(order.discount) > 0 && (
                      <div className="flex justify-between gap-2 text-muted-foreground">
                        <dt>{t("discount")}</dt>
                        <dd className="m-0 text-foreground">−{price(order.discount)}</dd>
                      </div>
                    )}
                    <div className="flex items-baseline justify-between gap-2 border-t border-border/60 pt-2 text-sm font-semibold">
                      <dt className="text-foreground">{t("grandTotal")}</dt>
                      <dd className="m-0 text-base text-primary">{price(order.totalAmount)}</dd>
                    </div>
                  </dl>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
