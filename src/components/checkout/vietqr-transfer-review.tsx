"use client";

import { useIsFetching, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BellRing, Check, Clock3, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { storefrontOrderQueryOptions } from "@/lib/storefront-order-query";
import { cn } from "@/lib/utils";
import { checkoutOutlineAction } from "./checkout-layout";
import { VietQrReportTime } from "./vietqr-report-time";

const reviewSeconds = 15 * 60;

export function VietQrTransferReview({ orderId, reportedAt, orderStatusHref, supportAction, prominent }: {
  orderId: string;
  reportedAt: string | null;
  orderStatusHref?: string;
  supportAction?: ReactNode;
  prominent?: boolean;
}) {
  const t = useTranslations("Account");
  const checkout = useTranslations("Checkout");
  const queryClient = useQueryClient();
  const orderQuery = storefrontOrderQueryOptions(orderId);
  const isChecking = !!useIsFetching({ queryKey: orderQuery.queryKey, exact: true });

  const report = useMutation({
    mutationFn: async () => {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/vietqr/report`, { method: "POST" });
      if (!response.ok) {
        if (response.status === 409) void queryClient.invalidateQueries({ queryKey: orderQuery.queryKey, exact: true });
        throw new Error(t(response.status === 503 ? "orderVietQrReportUnavailable" : "orderVietQrReportError"));
      }
      return response.json() as Promise<{ transferReportedAt: string }>;
    },
    onSuccess: async ({ transferReportedAt }) => {
      await queryClient.cancelQueries({ queryKey: orderQuery.queryKey, exact: true });
      queryClient.setQueryData(orderQuery.queryKey, (current) => current
        ? { ...current, order: { ...current.order, transferReportedAt } }
        : current);
      void queryClient.invalidateQueries({ queryKey: orderQuery.queryKey, exact: true });
    },
  });

  return (
    <div className="grid gap-2">
      {orderStatusHref ? (
        <h3 className="m-0 flex items-center gap-2 font-sans text-base font-semibold tracking-normal text-foreground">
          <Check className="size-5 shrink-0 rounded-full bg-emerald-50 p-0.5 text-emerald-700" aria-hidden />
          {t("orderVietQrReportReceived")}
        </h3>
      ) : prominent ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
          <Button type="button"
            className={cn(
              "h-auto min-h-11 w-full gap-2 rounded-sm bg-primary px-5 py-2.5 text-sm font-semibold tracking-normal text-primary-foreground whitespace-normal hover:bg-primary-hover sm:w-auto",
              reportedAt && "bg-primary/10 text-primary hover:bg-primary/10 disabled:opacity-100",
            )}
            onClick={() => report.mutate()} disabled={report.isPending || !!reportedAt} aria-busy={report.isPending}>
            {reportedAt ? <Check className="size-4 shrink-0" aria-hidden /> : report.isPending
              ? <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden />
              : <BellRing className="size-4 shrink-0" aria-hidden />}
            <span>{t(report.isPending && !reportedAt ? "orderVietQrReporting" : reportedAt ? "orderVietQrReportedAction" : "orderVietQrReport")}</span>
          </Button>
          <Button type="button" variant="outline"
            className="h-auto min-h-10 w-full rounded-sm border-border bg-background px-4 py-2 text-sm font-medium tracking-normal text-foreground hover:bg-muted sm:min-h-11 sm:w-auto sm:py-2.5"
            onClick={() => void queryClient.invalidateQueries({ queryKey: orderQuery.queryKey, exact: true })} disabled={isChecking}>
            {checkout("checkVietQrPayment")}
          </Button>
          {supportAction}
        </div>
      ) : (
        <>
          <h3 className="m-0 flex items-center gap-1.5 font-sans text-xs font-semibold tracking-normal">
            <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-neutral-100 text-[11px] tabular-nums text-muted-foreground">2</span>
            {t("orderVietQrReviewStep")}
          </h3>
          <Button type="button" variant="outline" size="sm"
            className={cn(checkoutOutlineAction, "h-auto min-h-10 justify-self-start whitespace-normal",
              reportedAt && "border-emerald-200 bg-emerald-50 text-emerald-800 disabled:opacity-100")}
            onClick={() => report.mutate()} disabled={report.isPending || !!reportedAt} aria-busy={report.isPending}>
            {reportedAt ? <Check className="size-4" aria-hidden /> : report.isPending
              ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden />
              : <BellRing className="size-4" aria-hidden />}
            {t(report.isPending && !reportedAt ? "orderVietQrReporting" : reportedAt ? "orderVietQrReportedAction" : "orderVietQrReport")}
          </Button>
        </>
      )}
      {orderStatusHref && reportedAt && <VietQrReviewCountdown reportedAt={reportedAt} />}
      {report.isError && <p role="alert" className="m-0 text-xs text-destructive">{report.error.message}</p>}
      {orderStatusHref ? (
        <Button variant="outline" size="sm" className={cn(checkoutOutlineAction, "justify-self-start")}
          render={<Link href={orderStatusHref} prefetch={false} />}>
          {checkout("viewOrderPaymentStatus")}
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      ) : !prominent ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" size="xs" className="min-h-9 rounded-[0.5rem] px-2 tracking-normal"
            onClick={() => void queryClient.invalidateQueries({ queryKey: orderQuery.queryKey, exact: true })} disabled={isChecking}>
            {checkout("checkVietQrPayment")}
          </Button>
          {supportAction}
        </div>
      ) : null}
    </div>
  );
}

export function VietQrReviewCountdown({ reportedAt, className }: { reportedAt: string; className?: string }) {
  const t = useTranslations("Account");
  const [now, setNow] = useState(Date.now);
  const deadline = Date.parse(reportedAt) + reviewSeconds * 1000;
  const remaining = Math.min(reviewSeconds, Math.max(0, Math.ceil((deadline - now) / 1000)));
  const delayed = remaining === 0;

  useEffect(() => {
    const updateClock = () => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) window.clearInterval(timer);
    };
    const timer = window.setInterval(updateClock, 250);
    updateClock();
    return () => window.clearInterval(timer);
  }, [deadline]);

  return (
    <div className={cn("grid gap-1.5 rounded-xl border px-3 py-2.5",
      delayed ? "border-amber-200 bg-amber-50/70" : "border-neutral-200 bg-neutral-50", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="m-0 flex min-w-0 items-center gap-1.5 text-xs leading-snug font-semibold">
          <Clock3 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          {t(delayed ? "orderVietQrReviewDelayed" : "orderVietQrReviewTimer")}
        </p>
        {!delayed && (
          <div role="timer" aria-live="off" aria-label={t("orderVietQrReviewTimer")} className="flex shrink-0 items-center gap-1 font-mono text-sm font-semibold tabular-nums">
            <span className="grid size-8 place-items-center rounded-[0.4rem] bg-neutral-900 text-white">{String(Math.floor(remaining / 60)).padStart(2, "0")}</span>
            <span aria-hidden="true">:</span>
            <span className="grid size-8 place-items-center rounded-[0.4rem] bg-neutral-900 text-white">{String(remaining % 60).padStart(2, "0")}</span>
          </div>
        )}
      </div>
      <VietQrReportTime reportedAt={reportedAt} />
      <p className="m-0 text-xs leading-snug text-muted-foreground" role="status">
        {t(delayed ? "orderVietQrReviewSupport" : "orderVietQrReviewNotice")}
      </p>
    </div>
  );
}
