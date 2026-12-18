"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, RefreshCw } from "lucide-react";
import {
  DASHBOARD_PERIODS,
  type AdminDashboardMetrics,
  type DashboardPeriod,
} from "@/lib/admin-dashboard";
import { cn, formatPrice } from "@/lib/utils";

type OrdersSummaryCardProps = {
  period: DashboardPeriod;
  onPeriodChange: (period: DashboardPeriod) => void;
  data?: AdminDashboardMetrics;
  isLoading: boolean;
  isFetching: boolean;
  onRefresh: () => void;
};

function formatDateRangeLabel(
  startDate: string,
  endDate: string,
  locale: string,
) {
  const formatter = new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
  const start = formatter.format(new Date(`${startDate}T00:00:00Z`));
  if (startDate === endDate) return start;
  const end = formatter.format(new Date(`${endDate}T00:00:00Z`));
  return `${start} – ${end}`;
}

function formatDeltaCount(current: number, previous: number) {
  const diff = current - previous;
  if (diff === 0) return "0";
  return diff > 0 ? `+${diff.toLocaleString()}` : diff.toLocaleString();
}

function formatDeltaPercent(current: number, previous: number): string | null {
  if (previous === 0) return current > 0 ? "+100%" : null;
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return "0%";
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

export function OrdersSummaryCard({
  period,
  onPeriodChange,
  data,
  isLoading,
  isFetching,
  onRefresh,
}: OrdersSummaryCardProps) {
  const locale = useLocale();
  const t = useTranslations("AdminDashboard");

  const currency = data?.currency ?? "VND";
  const summary = data?.summary;
  const previousSummary = data?.previousSummary;
  const totalOrders = summary?.ordersCount ?? 0;

  const statusLabel = (status: string) => {
    const known = ["PENDING", "PROCESSING", "SHIPPED", "DELIVERED", "COMPLETED", "CANCELLED"];
    return known.includes(status) ? t(`statuses.${status}`) : status;
  };

  const paymentLabel = (status: string) => {
    const known = ["PAID", "PENDING", "REFUNDED"];
    return known.includes(status) ? t(`payments.${status}`) : status;
  };

  const ordersDelta =
    summary && previousSummary
      ? formatDeltaCount(summary.ordersCount, previousSummary.ordersCount)
      : null;
  const revenueDeltaPct =
    summary && previousSummary
      ? formatDeltaPercent(summary.revenue, previousSummary.revenue)
      : null;

  return (
    <section
      aria-busy={isFetching}
      className="rounded-none border border-border bg-card text-card-foreground"
    >
      {/* Header + Period Tabs */}
      <div className="flex flex-col gap-2.5 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h2 className="text-base font-bold tracking-tight text-foreground">
            {t("ordersSummary")}
          </h2>
          {data ? (
            <span className="text-xs font-medium tabular-nums text-muted-foreground">
              {formatDateRangeLabel(data.range.startDate, data.range.endDate, locale)}
            </span>
          ) : (
            <span className="inline-block h-3.5 w-24 animate-pulse bg-muted" />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="tablist"
            aria-label={t("ordersSummary")}
            className="flex flex-wrap gap-1"
          >
            {DASHBOARD_PERIODS.map((option) => {
              const active = period === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onPeriodChange(option)}
                  className={cn(
                    "min-h-8 cursor-pointer rounded-none border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground/80 hover:border-foreground/40 hover:text-foreground",
                  )}
                >
                  {t(`periods.${option}`)}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isFetching}
            title={t("refresh")}
            aria-label={t("refresh")}
            className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-none border border-border bg-background px-2 text-foreground/80 transition-colors hover:border-foreground/40 hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw className={cn("size-3.5", isFetching && "animate-spin")} />
          </button>

          <Link
            href={`/${locale}/admin/orders`}
            className="inline-flex min-h-8 items-center gap-1 rounded-none border border-border bg-background px-2.5 text-xs font-semibold text-foreground transition-colors hover:border-primary hover:text-primary"
          >
            {t("viewAllOrders")}
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </div>
      </div>

      {/* Top KPI Strip */}
      <div
        className={cn(
          "grid grid-cols-1 divide-y divide-border border-b border-border sm:grid-cols-2 sm:divide-x sm:divide-y-0",
          isFetching && !isLoading && "opacity-75 transition-opacity",
        )}
      >
        <div className="p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t("kpis.orders")}
          </div>
          {isLoading || !summary ? (
            <div className="mt-1.5 h-8 w-24 animate-pulse bg-muted" />
          ) : (
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="text-3xl font-bold leading-none tabular-nums text-foreground">
                {summary.ordersCount.toLocaleString(locale)}
              </span>
              {ordersDelta !== null && (
                <span
                  className={cn(
                    "inline-flex items-center rounded-none border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                    summary.ordersCount >= (previousSummary?.ordersCount ?? 0)
                      ? "border-primary/30 bg-primary/[0.06] text-primary"
                      : "border-border bg-muted text-muted-foreground",
                  )}
                >
                  {ordersDelta} {t(`compareLabels.${period}`)}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t("kpis.revenue")}
            </span>
            <span className="text-[10px] text-muted-foreground">
              {t("kpis.revenueHint")}
            </span>
          </div>
          {isLoading || !summary ? (
            <div className="mt-1.5 h-8 w-36 animate-pulse bg-muted" />
          ) : (
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="text-3xl font-bold leading-none tabular-nums text-primary">
                {formatPrice(summary.revenue, locale, currency)}
              </span>
              {revenueDeltaPct !== null && (
                <span
                  className={cn(
                    "inline-flex items-center rounded-none border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                    summary.revenue >= (previousSummary?.revenue ?? 0)
                      ? "border-primary/30 bg-primary/[0.06] text-primary"
                      : "border-border bg-muted text-muted-foreground",
                  )}
                >
                  {revenueDeltaPct} {t(`compareLabels.${period}`)}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Order Status Breakdown */}
      <div
        className={cn(
          "space-y-3 p-3.5",
          isFetching && !isLoading && "opacity-75 transition-opacity",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t("statusSection")}
          </h3>
          {!isLoading && data && totalOrders === 0 && (
            <span className="text-xs text-muted-foreground">
              {t("noOrdersInPeriod")}
            </span>
          )}
        </div>

        {isLoading || !data ? (
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div
                key={index}
                className="space-y-2 rounded-none border border-border bg-background p-3"
              >
                <div className="h-3 w-20 animate-pulse bg-muted" />
                <div className="h-7 w-12 animate-pulse bg-muted" />
                <div className="h-1.5 w-full animate-pulse bg-muted" />
                <div className="h-3 w-24 animate-pulse bg-muted" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {data.statusBreakdown.map((row) => {
              const share =
                totalOrders > 0 ? Math.round((row.count / totalOrders) * 100) : 0;
              const isActionStatus =
                row.status === "PROCESSING" || row.status === "PENDING";
              const isCancelled = row.status === "CANCELLED";

              return (
                <Link
                  key={row.status}
                  href={`/${locale}/admin/orders?status=${encodeURIComponent(row.status)}`}
                  className={cn(
                    "group flex flex-col justify-between gap-2 rounded-none border p-3 transition-colors",
                    isActionStatus && row.count > 0
                      ? "border-primary/40 bg-primary/[0.04] hover:border-primary"
                      : isCancelled && row.count > 0
                        ? "border-destructive/30 bg-destructive/[0.03] hover:border-destructive"
                        : "border-border bg-background hover:border-foreground/40",
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={cn(
                        "text-xs font-bold uppercase tracking-wide",
                        isActionStatus && row.count > 0
                          ? "text-primary"
                          : isCancelled && row.count > 0
                            ? "text-destructive"
                            : "text-foreground/80",
                      )}
                    >
                      {statusLabel(row.status)}
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
                      {share}%
                    </span>
                  </div>

                  <div
                    className={cn(
                      "text-2xl font-bold leading-none tabular-nums",
                      isActionStatus && row.count > 0
                        ? "text-primary"
                        : isCancelled && row.count > 0
                          ? "text-destructive"
                          : "text-foreground",
                    )}
                  >
                    {row.count.toLocaleString(locale)}
                  </div>

                  <div className="h-1.5 w-full overflow-hidden bg-muted">
                    <div
                      className={cn(
                        "h-full transition-all",
                        isActionStatus
                          ? "bg-primary"
                          : isCancelled
                            ? "bg-destructive"
                            : "bg-foreground/70",
                      )}
                      style={{ width: `${share}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-1 text-xs tabular-nums text-muted-foreground">
                    <span className="truncate font-medium text-foreground/80">
                      {formatPrice(row.revenue, locale, currency)}
                    </span>
                    <ArrowRight
                      className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
                      aria-hidden
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* Compact Payment Status Strip */}
        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {t("paymentSection")}:
          </span>
          {isLoading || !data ? (
            <div className="flex gap-2">
              <span className="h-6 w-24 animate-pulse bg-muted" />
              <span className="h-6 w-24 animate-pulse bg-muted" />
              <span className="h-6 w-24 animate-pulse bg-muted" />
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {data.paymentBreakdown.map((item) => (
                <Link
                  key={item.status}
                  href={`/${locale}/admin/orders?payment=${encodeURIComponent(item.status)}`}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-none border px-2 py-1 text-xs tabular-nums transition-colors",
                    item.status === "PAID" && item.count > 0
                      ? "border-primary/30 bg-primary/[0.06] text-foreground hover:border-primary"
                      : item.status === "REFUNDED" && item.count > 0
                        ? "border-destructive/30 bg-destructive/[0.03] text-destructive hover:border-destructive"
                        : "border-border bg-background text-muted-foreground hover:border-foreground/40 hover:text-foreground",
                  )}
                >
                  <span className="font-semibold">{paymentLabel(item.status)}</span>
                  <span className="font-bold text-foreground">
                    {item.count.toLocaleString(locale)}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    ({formatPrice(item.revenue, locale, currency)})
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
