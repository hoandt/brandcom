"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { storefrontOrderQueryOptions } from "@/lib/storefront-order-query";

export function VietQrTransferReview({ orderId, reportedAt, supportAction }: {
  orderId: string;
  reportedAt?: string | null;
  supportAction?: ReactNode;
}) {
  const t = useTranslations("Account");
  const checkout = useTranslations("Checkout");
  const queryClient = useQueryClient();
  const { queryKey } = storefrontOrderQueryOptions(orderId);
  const paymentApi = `/api/orders/${encodeURIComponent(orderId)}/vietqr`;

  const check = useMutation({
    mutationFn: async () => {
      const response = await fetch(`${paymentApi}/check`, { method: "POST", cache: "no-store" });
      if (response.status === 409) void queryClient.invalidateQueries({ queryKey, exact: true });
      if (!response.ok) throw new Error(checkout("vietQrPaymentCheckError"));
      const { paymentStatus } = await response.json();
      if (paymentStatus !== "PAID" && paymentStatus !== "PENDING") throw new Error(checkout("vietQrPaymentCheckError"));
      return paymentStatus as "PAID" | "PENDING";
    },
    onSuccess: async (paymentStatus) => {
      if (paymentStatus === "PAID") {
        await queryClient.cancelQueries({ queryKey, exact: true });
        queryClient.setQueryData(queryKey, (current) => current
          ? { ...current, order: { ...current.order, paymentStatus }, vietQr: null }
          : current);
      }
      void queryClient.invalidateQueries({ queryKey, exact: true });
    },
  });

  const report = useMutation({
    mutationFn: async () => {
      const response = await fetch(`${paymentApi}/report`, { method: "POST" });
      if (response.status === 409) void queryClient.invalidateQueries({ queryKey, exact: true });
      if (!response.ok) throw new Error(t(response.status === 503 ? "orderVietQrReportUnavailable" : "orderVietQrReportError"));
      return response.json() as Promise<{ transferReportedAt: string }>;
    },
    onSuccess: async ({ transferReportedAt }) => {
      await queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData(queryKey, (current) => current
        ? { ...current, order: { ...current.order, transferReportedAt } }
        : current);
      void queryClient.invalidateQueries({ queryKey, exact: true });
    },
  });

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          className="min-h-11 w-full gap-2 rounded-sm sm:w-auto"
          aria-busy={check.isPending}
          disabled={check.isPending || report.isPending}
          onClick={() => {
            report.reset();
            check.mutate();
          }}
        >
          {check.isPending ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
          {checkout(check.isPending ? "checkingVietQrPayment" : "checkVietQrPayment")}
        </Button>
        {!reportedAt && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full rounded-sm sm:w-auto"
            aria-busy={report.isPending}
            disabled={check.isPending || report.isPending}
            onClick={() => {
              check.reset();
              report.mutate();
            }}
          >
            {t(report.isPending ? "orderVietQrReporting" : "orderVietQrReport")}
          </Button>
        )}
      </div>
      {check.isError && <p role="alert" className="m-0 text-xs text-destructive">{check.error.message}</p>}
      {check.data === "PENDING" && (
        <p role="status" className="m-0 text-xs text-muted-foreground">{checkout("vietQrPaymentNotMatched")}</p>
      )}
      {report.isError && <p role="alert" className="m-0 text-xs text-destructive">{report.error.message}</p>}
      {supportAction}
    </div>
  );
}
