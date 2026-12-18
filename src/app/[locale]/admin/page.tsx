"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { OrdersSummaryCard } from "@/components/admin/orders-summary-card";
import type {
  AdminDashboardMetrics,
  DashboardPeriod,
} from "@/lib/admin-dashboard";
import { formatPrice } from "@/lib/utils";

export default function AdminDashboardPage() {
  const locale = useLocale();
  const t = useTranslations("AdminDashboard");
  const [period, setPeriod] = useState<DashboardPeriod>("today");

  const { data, isPending, isFetching, isError, refetch } =
    useQuery<AdminDashboardMetrics>({
      queryKey: ["admin-metrics", period],
      queryFn: async ({ signal }) => {
        const params = new URLSearchParams({ period });
        const res = await fetch(`/api/admin/metrics?${params}`, { signal });
        if (!res.ok) {
          if (res.status === 401) {
            window.location.href = `/${locale}/admin/login`;
            throw new Error("Unauthorized");
          }
          throw new Error("Failed to fetch metrics");
        }
        return res.json();
      },
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      placeholderData: keepPreviousData,
    });

  const currency = data?.currency ?? "VND";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
      </div>

      {isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-none border border-destructive/40 bg-card p-3 text-xs text-destructive"
        >
          <span>{t("loadError")}</span>
          <button
            type="button"
            onClick={() => void refetch()}
            className="cursor-pointer rounded-none border border-destructive/40 px-2.5 py-1 font-semibold hover:bg-destructive/10"
          >
            {t("retry")}
          </button>
        </div>
      ) : (
        <>
          <OrdersSummaryCard
            period={period}
            onPeriodChange={setPeriod}
            data={data}
            isLoading={isPending}
            isFetching={isFetching}
            onRefresh={() => void refetch()}
          />

          {/* Lifetime Overview */}
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-none border border-border bg-card p-3.5 text-card-foreground shadow-none">
              <div className="flex flex-row items-center justify-between space-y-0 pb-1">
                <h3 className="text-xs font-medium uppercase tracking-tight text-muted-foreground">
                  {t("kpis.lifetimeRevenue")}
                </h3>
              </div>
              <div className="text-xl font-bold tabular-nums">
                {isPending || !data ? (
                  <MetricSkeleton />
                ) : (
                  formatPrice(data.revenue, locale, currency)
                )}
              </div>
              <p className="text-[10px] text-muted-foreground">
                {t("kpis.lifetimeRevenueHint")}
              </p>
            </div>
            <div className="rounded-none border border-border bg-card p-3.5 text-card-foreground shadow-none">
              <div className="flex flex-row items-center justify-between space-y-0 pb-1">
                <h3 className="text-xs font-medium uppercase tracking-tight text-muted-foreground">
                  {t("kpis.lifetimeOrders")}
                </h3>
              </div>
              <div className="text-xl font-bold tabular-nums">
                {isPending || !data ? (
                  <MetricSkeleton />
                ) : (
                  data.ordersCount.toLocaleString(locale)
                )}
              </div>
              <p className="text-[10px] text-muted-foreground">
                {t("kpis.lifetimeOrdersHint")}
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function MetricSkeleton() {
  return (
    <span
      className="my-1 block h-6 w-28 animate-pulse bg-muted"
      aria-label="Loading metric"
    />
  );
}
