"use client";

import { ChevronLeft, Package } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { BuyAgainButton } from "@/components/account/buy-again-button";
import { OrderCancelButton } from "@/components/account/order-cancel-button";
import { OrderPhoneSignIn } from "@/components/account/order-phone-sign-in";
import { OrderProgress } from "@/components/account/order-progress";
import { CheckoutSection, CheckoutSectionHeader } from "@/components/checkout/checkout-layout";
import { PaymentSupportButton } from "@/components/checkout/payment-support-button";
import { VietQrPayment } from "@/components/checkout/vietqr-payment";
import { VietQrReportTime } from "@/components/checkout/vietqr-report-time";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isPendingVietQrOrder, OrderSignInRequired, useStorefrontOrder } from "@/lib/storefront-order-query";
import { formatPrice } from "@/lib/utils";

const panel = "rounded-[14px] border border-border/65 bg-card";

export function OrderDetailsClient({ id, locale, hasZaloWebLogin }: { id: string; locale: string; hasZaloWebLogin: boolean }) {
  const t = useTranslations("Account");
  const ordersHref = `/${locale}/account/orders`;
  const { data, error, isPending, isError, isFetching, refetch } = useStorefrontOrder(id);

  if (error instanceof OrderSignInRequired) return <OrderPhoneSignIn hasZaloWebLogin={hasZaloWebLogin} />;

  if (isPending) {
    return (
      <div className="space-y-3" role="status" aria-label={t("orderLoading")}>
        <Skeleton className="h-14 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <div className="grid gap-3 md:grid-cols-2">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
        <Skeleton className="h-48 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
    );
  }

  if (!data?.order) {
    return (
      <div className={`${panel} flex min-h-48 flex-col items-center justify-center gap-3 p-6 text-center font-sans`}>
        <p className="text-sm font-medium" role={isError ? "alert" : undefined}>
          {isError ? t("orderLoadError") : t("orderNotFound")}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {isError && (
            <Button variant="outline" className="rounded-lg" disabled={isFetching} onClick={() => void refetch()}>
              {t("orderRetry")}
            </Button>
          )}
          <Button variant="ghost" className="rounded-lg" render={<Link href={ordersHref} />}>
            {t("backToOrders")}
          </Button>
        </div>
      </div>
    );
  }

  const { order, variantMap, vietQr } = data;
  const paymentStatuses: Record<string, string> = {
    PENDING: t("orderUnpaid"),
    PAID: t("orderPaid"),
    REFUNDED: t("orderRefunded"),
  };
  const isCancelled = order.orderStatus === "CANCELLED";
  const isCompleted = order.orderStatus === "COMPLETED";
  const canCancel = order.orderStatus === "PENDING" || order.orderStatus === "PROCESSING";
  const canPay = !isError && isPendingVietQrOrder(order);
  const paymentMethod = ["COD", "Cash on Delivery"].includes(order.paymentMethod)
    ? t("orderCashOnDelivery")
    : ["VNPAY", "VIETQR"].includes(order.paymentMethod) ? "VietQR" : order.paymentMethod;
  const price = (amount: string | number) => formatPrice(Number(amount), locale);
  const items = order.items.map((item) => ({
    ...item,
    variantName: item.variantName ?? undefined,
    price: Number(item.price),
    image: variantMap?.[item.variantId]?.product?.images?.[0]?.url,
    productSlug: variantMap?.[item.variantId]?.product?.slug,
  }));

  return (
    <div className="space-y-4 pb-6 text-left font-sans sm:pb-0">
      <header className={`${panel} flex items-center gap-2 px-3 py-2.5 sm:px-4`}>
        <Button variant="ghost" size="icon" className="-ml-1 shrink-0 rounded-full" render={<Link href={ordersHref} />}>
          <ChevronLeft aria-hidden="true" />
          <span className="sr-only">{t("backToOrders")}</span>
        </Button>
        <h1 className="m-0 min-w-0 break-words font-sans text-base leading-snug font-bold tracking-normal text-foreground sm:text-lg">
          {t("orderNumber", { number: order.orderNumber })}
        </h1>
      </header>

      <OrderProgress order={order} />

      {canPay && (
        <VietQrPayment details={vietQr ?? null} orderNumber={order.orderNumber} orderId={order.id} orderCreatedAt={order.createdAt} transferReportedAt={order.transferReportedAt}
          supportAction={<PaymentSupportButton variant="inline" />} />
      )}
      {isError && isPendingVietQrOrder(order) && (
        <section className={`${panel} flex flex-wrap items-center gap-2 p-3`}>
          <p role="alert" className="m-0 text-sm text-destructive">{t("orderLoadError")}</p>
          <Button type="button" variant="outline" disabled={isFetching} onClick={() => void refetch()}>{t("orderRetry")}</Button>
        </section>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <CheckoutSectionHeader label={t("shippingAddress")} />
          <CheckoutSection className="p-3.5 sm:p-4">
            <address className="space-y-0.5 break-words text-sm leading-relaxed not-italic">
              <div className="font-medium capitalize text-foreground">{order.customerName}</div>
              <div className="text-muted-foreground">{order.customerPhone}</div>
              <div className="text-muted-foreground">{order.address}</div>
            </address>
          </CheckoutSection>
        </div>

        <div>
          <CheckoutSectionHeader label={t("paymentMethod")} />
          <CheckoutSection className="space-y-2 p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              <p className="m-0 font-medium text-foreground">{paymentMethod}</p>
              <span className={`rounded-sm px-2 py-1 text-xs leading-none font-medium ${order.paymentStatus === "PAID" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
                {canPay && order.transferReportedAt ? t("orderVietQrReviewPending") : paymentStatuses[order.paymentStatus] ?? order.paymentStatus}
              </span>
            </div>
            {!canPay && order.transferReportedAt && <VietQrReportTime reportedAt={order.transferReportedAt} />}
          </CheckoutSection>
        </div>
      </div>

      <div>
        <CheckoutSectionHeader label={t("orderItems")} />
        <CheckoutSection>
          <ul className="divide-y divide-border/70">
            {items.map((item) => (
              <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 p-3.5 sm:px-4">
                <div className="relative grid size-14 place-items-center overflow-hidden rounded-[8px] border border-border/70 bg-muted sm:size-16">
                  {item.image ? (
                    <Image src={item.image} alt="" fill sizes="(min-width: 640px) 64px, 56px" className="object-cover" />
                  ) : (
                    <Package aria-hidden="true" className="size-5 text-muted-foreground" />
                  )}
                </div>
                <div className="grid min-w-0 gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0 space-y-1">
                    <h3 className="m-0 break-words font-sans text-sm leading-snug font-medium tracking-normal text-foreground">{item.productName}</h3>
                    {item.variantName && <p className="break-words text-xs text-muted-foreground">{item.variantName}</p>}
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      {item.sku && (
                        <span className="max-w-full break-words">
                          <span className="text-muted-foreground">{t("orderSku")} </span>
                          <span className="font-medium tabular-nums">{item.sku}</span>
                        </span>
                      )}
                      <span className="text-muted-foreground tabular-nums">{t("orderQuantity", { count: item.quantity })}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums sm:flex-col sm:items-end sm:text-right">
                    <span className="text-sm font-medium">{price(item.price * item.quantity)}</span>
                    {item.quantity > 1 && <span className="text-xs text-muted-foreground">{t("orderUnitPrice", { price: price(item.price) })}</span>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </CheckoutSection>
      </div>

      <div>
        <CheckoutSectionHeader label={t("orderSummary")} />
        <CheckoutSection className="p-3.5 sm:p-4">
          <dl className="space-y-1.5 text-sm tabular-nums">
            <div className="flex justify-between gap-3 text-muted-foreground">
              <dt>{t("subtotal")}</dt>
              <dd>{price(order.subtotal)}</dd>
            </div>
            <div className="flex justify-between gap-3 text-muted-foreground">
              <dt>{t("shippingFee")}</dt>
              <dd>{price(order.shippingFee)}</dd>
            </div>
            {Number(order.discount) > 0 && (
              <div className="flex justify-between gap-3 text-muted-foreground">
                <dt>{t("discount")}</dt>
                <dd>{price(-Number(order.discount))}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3 border-t border-border/70 pt-2.5">
              <dt className="font-semibold text-foreground">{t("orderTotal")}</dt>
              <dd className="text-lg font-bold text-primary">{price(order.totalAmount)}</dd>
            </div>
          </dl>
        </CheckoutSection>
      </div>

      {(canCancel || isCompleted || isCancelled) && (
        <div className="flex flex-wrap justify-end gap-2">
          {canCancel && <OrderCancelButton orderId={order.id} />}
          {isCompleted && (
            <Button variant="outline" className="rounded-lg">{t("writeReview")}</Button>
          )}
          {(isCompleted || isCancelled) && <BuyAgainButton items={items} locale={locale} />}
        </div>
      )}
    </div>
  );
}
