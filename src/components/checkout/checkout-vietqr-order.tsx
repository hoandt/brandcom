"use client";

import { ArrowRight, Check, Copy, MapPin, Package, Truck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isPendingVietQrOrder, useStorefrontOrder } from "@/lib/storefront-order-query";
import { cn, formatPrice } from "@/lib/utils";
import { PaymentSupportButton } from "./payment-support-button";
import { VietQrBankPicker } from "./vietqr-bank-picker";
import {
  VietQrActionPanel,
  VietQrActionPanelSkeleton,
  VietQrCodeCard,
  VietQrCodeCardSkeleton,
  VietQrHeaderTimer,
} from "./vietqr-payment";
import styles from "./vietqr-payment.module.css";
import { VietQrPaidReceipt } from "./vietqr-paid-receipt";
import { VietQrTransferReview } from "./vietqr-transfer-review";

export function CheckoutVietQrOrder({ id }: { id: string }) {
  const t = useTranslations("Checkout");
  const account = useTranslations("Account");
  const locale = useLocale();
  const query = useStorefrontOrder(id);
  const order = query.data?.order;
  const details = query.data?.vietQr ?? null;
  const payment = useRef<HTMLElement>(null);
  const [copiedOrderNumber, setCopiedOrderNumber] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const paid = order?.paymentStatus === "PAID";
  const pending = isPendingVietQrOrder(order);
  const reportedAt = pending ? order?.transferReportedAt : null;
  const showQrPane = query.isPending || (pending && !reportedAt);
  const showBankPicker = pending && !reportedAt && order && details;
  const orderHref = `/${locale}/account/orders/${encodeURIComponent(id)}`;
  const price = (amount: string | number) => formatPrice(Number(amount), locale, "VND");

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  useEffect(() => {
    if (query.isPending) return;
    payment.current?.focus({ preventScroll: true });
    payment.current?.scrollIntoView({ block: "start" });
  }, [id, query.isPending, reportedAt]);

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
          {/* Unified top order status strip (Binance P2P header pattern) */}
          <header className="flex flex-col gap-2 border-b border-border/70 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-6 sm:py-3.5">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="m-0 font-sans text-base font-semibold leading-tight tracking-normal text-foreground sm:text-lg" aria-live="polite">
                  {order ? t("orderPlaced") : account("orderVietQrOrderTitle")}
                </h1>
                {pending && (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1.5 rounded-sm bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
                  >
                    <span
                      aria-hidden="true"
                      className={cn("size-1.5 rounded-full bg-primary", !reportedAt && "motion-safe:animate-pulse")}
                    />
                    {account(reportedAt ? "orderVietQrReviewPending" : "orderVietQrPending")}
                  </span>
                )}
              </div>
              {order && (
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                  <span className="font-mono [overflow-wrap:anywhere]">
                    {t("orderConfirmationNumber", { number: order.orderNumber })}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyOrderNumber()}
                    aria-label={account("orderVietQrCopy", { field: order.orderNumber })}
                    className={cn(
                      "inline-flex size-6 items-center justify-center rounded-sm transition-colors hover:bg-muted hover:text-foreground",
                      copiedOrderNumber && "bg-primary/10 text-primary",
                    )}
                  >
                    {copiedOrderNumber ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end sm:gap-3">
              {pending && !reportedAt && order && (
                <VietQrHeaderTimer
                  orderId={order.id}
                  orderCreatedAt={order.createdAt}
                  transferReportedAt={order.transferReportedAt}
                />
              )}
              {order && !reportedAt && (
                <Link
                  href={orderHref}
                  prefetch={false}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary transition-opacity hover:underline"
                >
                  <span>{t("viewPlacedOrder")}</span>
                  <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                </Link>
              )}
            </div>
          </header>

          {(query.isPending || showBankPicker) && (
            <div className={cn(styles.mobileOnly, "border-b border-border/70 px-3 py-3 sm:px-6")}>
              {showBankPicker ? (
                <VietQrBankPicker orderId={order.id} amount={details.amount} compact />
              ) : (
                <div role="status" aria-label={account("orderVietQrBankListLoading")} className="grid gap-1.5">
                  <Skeleton className="h-4 w-40 rounded-sm motion-reduce:animate-none" />
                  <div className="grid grid-cols-4 gap-1.5">
                    {Array.from({ length: 8 }, (_, index) => (
                      <Skeleton key={index} className="h-16 rounded-sm motion-reduce:animate-none" />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Unified split-pane workspace: Mobile shows QR -> Payment -> Order summary; Desktop splits Left (Payment + Summary) | Right (QR) */}
          <div className={cn("grid", showQrPane && "lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:grid-rows-[auto_1fr]")}>
            {/* QR pane: top on mobile, pinned right on desktop */}
            {showQrPane && (
              <aside className="order-1 flex items-start justify-center border-b border-border/70 bg-muted/20 px-3 py-3 sm:px-5 sm:py-5 lg:order-none lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:border-b-0 lg:border-l">
                <div className="w-full lg:sticky lg:top-24">
                  {query.isPending ? (
                    <VietQrCodeCardSkeleton />
                  ) : order ? (
                    <VietQrCodeCard
                      key={order.id}
                      details={details}
                      orderNumber={order.orderNumber}
                      orderId={order.id}
                    />
                  ) : null}
                </div>
              </aside>
            )}

            {/* Payment action pane: immediately below QR on mobile, top-left on desktop */}
            <div className="order-2 min-w-0 px-3 py-4 sm:px-6 sm:py-5 lg:order-none lg:col-start-1 lg:row-start-1">
              {order && query.isRefetchError && (
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <p role="alert" className="m-0 text-xs text-destructive">{account("orderLoadError")}</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}>
                    {account("orderRetry")}
                  </Button>
                </div>
              )}

              {query.isPending ? (
                <VietQrActionPanelSkeleton />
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
              ) : reportedAt ? (
                <VietQrTransferReview orderId={order.id} reportedAt={reportedAt} orderStatusHref={orderHref} />
              ) : pending ? (
                <VietQrActionPanel
                  key={order.id}
                  details={details}
                  orderId={order.id}
                  orderCreatedAt={order.createdAt}
                  transferReportedAt={order.transferReportedAt}
                  supportAction={<PaymentSupportButton showZalo variant="inline" />}
                />
              ) : paid && order.orderStatus !== "CANCELLED" ? (
                <VietQrPaidReceipt amount={Number(order.totalAmount)} orderNumber={order.orderNumber} reportedAt={order.transferReportedAt} />
              ) : (
                <p role="status" className="m-0 flex items-center gap-2 rounded-sm bg-muted px-3 py-2.5 text-sm font-semibold">
                  {account(order.orderStatus === "CANCELLED" ? "statusCancelled" : order.paymentStatus === "REFUNDED" ? "orderRefunded" : "orderUnpaid")}
                </p>
              )}
            </div>

            {/* Order summary: below payment on both mobile and desktop */}
            {order && (
              <div className="order-3 min-w-0 space-y-4 border-t border-border/70 px-3 py-4 sm:px-6 lg:order-none lg:col-start-1 lg:row-start-2">
                {/* Order items */}
                <div>
                  <h2 className="m-0 mb-2.5 flex items-center gap-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-muted-foreground">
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
                      <h3 className="m-0 mb-1.5 flex items-center gap-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{account("shippingAddress")}</span>
                      </h3>
                      <address className="m-0 text-xs leading-relaxed not-italic text-muted-foreground">
                        <p className="m-0 font-medium text-foreground">{order.customerName} · {order.customerPhone}</p>
                        <p className="m-0 mt-0.5">{[order.address, order.ward, order.district, order.province].filter(Boolean).join(", ")}</p>
                      </address>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-xs">
                      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <Truck className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{order.shippingCarrier || t("shippingCarrier")}</span>
                      </span>
                      <span className="font-medium tabular-nums text-foreground">{price(order.shippingFee)}</span>
                    </div>
                  </div>

                  <div className="border-t border-border/50 pt-3 sm:border-t-0 sm:pt-0">
                    <h3 className="m-0 mb-1.5 font-sans text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {t("billDetails")}
                    </h3>
                    <dl className="m-0 space-y-1.5 text-xs tabular-nums">
                      <div className="flex justify-between gap-2 text-muted-foreground">
                        <dt>{t("itemsTotal")}</dt>
                        <dd className="m-0 text-foreground">{price(order.subtotal)}</dd>
                      </div>
                      <div className="flex justify-between gap-2 text-muted-foreground">
                        <dt>{t("deliveryCharge")}</dt>
                        <dd className="m-0 text-foreground">{price(order.shippingFee)}</dd>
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
          </div>
        </section>
      </div>
    </div>
  );
}
