"use client";

import { Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { formatPrice } from "@/lib/utils";
import { VietQrReportTime } from "./vietqr-report-time";

export function VietQrPaidReceipt({ amount, orderNumber, reportedAt }: {
  amount: number;
  orderNumber: string;
  reportedAt?: string | null;
}) {
  const t = useTranslations("Account");
  const locale = useLocale();

  return (
    <div role="status" className="grid gap-3 rounded-[0.9rem] border border-emerald-200 bg-emerald-50/70 p-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700">
          <Check className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="m-0 text-sm font-semibold text-emerald-900">{t("orderPaid")}</p>
          <p className="m-0 break-all text-xs text-emerald-800">{t("orderNumber", { number: orderNumber })}</p>
          {reportedAt && <VietQrReportTime reportedAt={reportedAt} />}
        </div>
      </div>
      <strong className="text-lg font-semibold tracking-tight tabular-nums text-emerald-800">
        {formatPrice(amount, locale, "VND")}
      </strong>
    </div>
  );
}
