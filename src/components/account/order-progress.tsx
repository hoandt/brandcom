"use client";

import { Check, CircleX, ClipboardCheck, Package, PackageCheck, Truck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { isPendingVietQrOrder } from "@/lib/storefront-order-query";
import { cn } from "@/lib/utils";

const steps = [
  { label: "orderProgressPlaced", icon: ClipboardCheck },
  { label: "orderProgressPreparing", icon: Package },
  { label: "orderShipped", icon: Truck },
  { label: "orderDelivered", icon: PackageCheck },
] as const;

const stepByStatus = new Map([
  ["PENDING", 0],
  ["PROCESSING", 1],
  ["SHIPPED", 2],
  ["DELIVERED", 3],
  ["COMPLETED", 3],
]);

type OrderProgressProps = {
  order: {
    orderStatus: string;
    paymentStatus: string;
    paymentMethod: string;
    transferReportedAt?: string | null;
  };
};

export function OrderProgress({ order }: OrderProgressProps) {
  const t = useTranslations("Account");
  const headingId = useId();
  const { orderStatus } = order;
  const stage = stepByStatus.get(orderStatus);
  const awaitingTransfer = stage !== undefined && stage < 2 && isPendingVietQrOrder(order);
  const current = awaitingTransfer ? 0 : stage;
  const delivered = current === steps.length - 1;
  const cancelled = orderStatus === "CANCELLED";

  return (
    <section aria-labelledby={headingId} className="rounded-[14px] border border-border bg-card px-3 py-3.5 sm:px-4 sm:py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h2 id={headingId} className="m-0 font-sans text-sm font-semibold text-foreground">{t("orderProgress")}</h2>
        {awaitingTransfer && (
          <p role="status" className="m-0 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900">
            {t(order.transferReportedAt ? "orderVietQrReviewPending" : "orderVietQrPending")}
          </p>
        )}
      </div>
      {current === undefined ? (
        <p role="status" className={cn("m-0 mt-2 flex items-center gap-2 text-sm font-medium", cancelled ? "text-destructive" : "text-muted-foreground")}>
          {cancelled && <CircleX className="size-4 shrink-0" aria-hidden />}
          {cancelled ? t("statusCancelled") : orderStatus}
        </p>
      ) : (
        <ol className="m-0 mt-3 grid list-none grid-cols-4 p-0">
          {steps.map(({ label, icon }, index) => {
            const active = index === current;
            const complete = index < current || delivered;
            const Icon = complete ? Check : icon;

            return (
              <li key={label} aria-current={active ? "step" : undefined}
                className="relative grid min-w-0 content-start justify-items-center gap-1.5 px-1 text-center">
                {index < steps.length - 1 && (
                  <span aria-hidden className={cn("absolute top-[17px] right-[calc(-50%+18px)] left-[calc(50%+18px)] h-0.5", complete ? "bg-primary/45" : "bg-border")} />
                )}
                <span className={cn("relative grid size-9 place-items-center rounded-full border",
                  complete ? "border-primary bg-primary text-primary-foreground"
                    : active ? "border-primary bg-accent text-primary ring-2 ring-primary/10"
                      : "border-border bg-muted text-muted-foreground")}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className={cn("max-w-full text-xs leading-snug [overflow-wrap:anywhere]",
                  active ? "font-semibold text-primary" : complete ? "font-medium text-foreground" : "text-muted-foreground")}>
                  {t(label)}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
