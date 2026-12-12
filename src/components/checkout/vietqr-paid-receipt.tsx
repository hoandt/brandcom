"use client";

import { Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { formatPrice } from "@/lib/utils";

export function VietQrPaidReceipt({ amount, orderNumber }: {
  amount: number;
  orderNumber: string;
}) {
  const t = useTranslations("Account");
  const locale = useLocale();

  return (
    <div role="status" className="grid gap-3 rounded-sm border border-primary/20 bg-primary/[0.06] p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
          <Check className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="m-0 text-sm font-semibold text-primary">{t("orderPaid")}</p>
          <p className="m-0 break-all text-xs text-muted-foreground">{t("orderNumber", { number: orderNumber })}</p>
        </div>
      </div>
      <strong className="text-lg font-semibold tracking-tight tabular-nums text-foreground">
        {formatPrice(amount, locale, "VND")}
      </strong>
    </div>
  );
}
