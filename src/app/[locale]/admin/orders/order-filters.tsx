"use client";

import { ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_ORDER_STATUSES, ADMIN_PANCAKE_FILTERS, ADMIN_PAYMENT_STATUSES, type AdminPancakeFilter } from "@/lib/order-management";
import { cn } from "@/lib/utils";

const primarySyncFilters = ADMIN_PANCAKE_FILTERS.filter(value => value !== "PENDING" && value !== "SKIPPED");
const advancedSyncFilters = ["PENDING", "SKIPPED"] as const;

function FilterMenu<T extends string>({ title, value, options, advanced, label, onChange }: {
  title: string;
  value: T;
  options: readonly T[];
  advanced?: { title: string; options: readonly T[] };
  label: (value: T) => string;
  onChange: (value: T) => void;
}) {
  const currentLabel = label(value);
  const option = (item: T) => (
    <DropdownMenuRadioItem key={item} value={item} closeOnClick className="min-h-8 rounded-sm px-2.5 pr-8 text-xs">
      {label(item)}
    </DropdownMenuRadioItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`${title}, ${currentLabel}`} className={cn(
        "inline-flex min-h-10 min-w-0 max-w-full items-center justify-between gap-1.5 rounded-sm border bg-background px-2.5 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:min-h-9 sm:gap-2",
        value !== "ALL" && "border-primary/30 bg-primary/[0.06] text-primary hover:bg-primary/10",
      )}>
        <span className="flex min-w-0 flex-col items-start text-left leading-tight sm:flex-row sm:items-center sm:gap-2">
          <span className="max-w-full truncate text-[10px] text-muted-foreground sm:text-xs">{title}</span>
          <span className="max-w-full truncate font-semibold">{currentLabel}</span>
        </span>
        <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={title} className="min-w-52 rounded-sm p-1">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map(option)}
          {advanced && <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="px-2.5 text-xs text-muted-foreground">{advanced.title}</DropdownMenuLabel>
              {advanced.options.map(option)}
            </DropdownMenuGroup>
          </>}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type Filters = {
  status: typeof ADMIN_ORDER_STATUSES[number];
  payment: typeof ADMIN_PAYMENT_STATUSES[number];
  sync: AdminPancakeFilter;
};

export function OrderFilters({ locale, filters, counts, loading }: {
  locale: string; filters: Filters; counts?: Record<string, number>; loading: boolean;
}) {
  const t = useTranslations("AdminOrders");
  const dashboard = useTranslations("AdminDashboard");
  const pancake = useTranslations("PancakeOrderSync");
  const all = useTranslations("AdminPaymentReconciliation")("filters.all");
  const router = useRouter();
  const hasSecondaryFilters = filters.payment !== "ALL" || filters.sync !== "ALL";
  const countsReady = Boolean(counts);
  const activeTab = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const tab = activeTab.current;
    const strip = tab?.parentElement;
    if (!tab || !strip) return;
    const bounds = strip.getBoundingClientRect();
    const { left, right } = tab.getBoundingClientRect();
    if (left < bounds.left) strip.scrollLeft += left - bounds.left;
    else if (right > bounds.right) strip.scrollLeft += right - bounds.right;
  }, [filters.status, countsReady, locale]);

  function href(change: Partial<Filters>) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...filters, ...change })) {
      if (value !== "ALL") params.set(key, value);
    }
    const query = params.toString();
    return `/${locale}/admin/orders${query ? `?${query}` : ""}`;
  }
  return (
    <div className="min-w-0 space-y-2">
      <div className={cn("grid grid-cols-2 items-center gap-1.5 sm:flex sm:flex-wrap sm:gap-2",
        hasSecondaryFilters && "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]")}>
        <FilterMenu title={t("paymentStatus")} value={filters.payment} options={ADMIN_PAYMENT_STATUSES}
          label={value => value === "ALL" ? all : dashboard(`payments.${value}`)}
          onChange={payment => router.push(href({ payment }), { scroll: false })} />
        <FilterMenu title={pancake("column")} value={filters.sync} options={primarySyncFilters}
          advanced={{ title: t("advanced"), options: advancedSyncFilters }}
          label={value => value === "ALL" ? all : pancake(`status.${value}`)}
          onChange={sync => router.push(href({ sync }), { scroll: false })} />
        {hasSecondaryFilters && (
          <Link href={href({ payment: "ALL", sync: "ALL" })} prefetch={false} scroll={false} title={t("clearFilters")}
            className="inline-flex min-h-9 min-w-9 items-center justify-center gap-1 px-1 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-primary">
            <X className="size-3.5" aria-hidden /><span className="sr-only sm:not-sr-only">{t("clearFilters")}</span>
          </Link>
        )}
      </div>
      <nav aria-label={dashboard("statusSection")} className="flex gap-1 overflow-x-auto border-b">
        {ADMIN_ORDER_STATUSES.map(status => {
          const active = status === filters.status;
          const label = status === "ALL" ? all : dashboard(`statuses.${status}`);
          const count = counts?.[status]?.toLocaleString(locale);
          return (
            <Link key={status} ref={active ? activeTab : undefined} href={href({ status })} prefetch={false} scroll={false} aria-current={active ? "page" : undefined}
              aria-label={count === undefined ? label : `${label} (${count})`}
              className={cn("inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                active && "border-primary text-primary hover:text-primary")}>
              {label}
              {count !== undefined ? (
                <span className={cn("min-w-5 rounded-sm bg-muted px-1 text-center text-[11px] tabular-nums", active && "bg-primary/10")}>
                  {count}
                </span>
              ) : loading ? <Skeleton aria-hidden className="h-4 w-5 rounded-sm" /> : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
