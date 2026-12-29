"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, ChevronRight, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ADMIN_ORDER_STATUSES, ADMIN_PANCAKE_FILTERS, ADMIN_PAYMENT_STATUSES, canBulkDeleteOrder,
  type AdminOrdersPage, type AdminPancakeFilter, type AdminPancakeStatus,
} from "@/lib/order-management";
import { cn, formatPrice } from "@/lib/utils";

const endpoint = "/api/admin/orders";
const queryKey = ["admin", "orders"] as const;
const filterChip = "inline-flex min-h-8 items-center gap-1 rounded-sm border px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2";
const checkbox = "size-4 align-middle accent-primary disabled:opacity-50";
const orderColors: Record<string, string> = {
  PROCESSING: "bg-blue-100 text-blue-800",
  SHIPPED: "bg-purple-100 text-purple-800",
  DELIVERED: "bg-green-100 text-green-800",
  CANCELLED: "bg-red-100 text-red-800",
};
const paymentColors: Record<string, string> = {
  PAID: "bg-green-100 text-green-800",
  PENDING: "bg-amber-100 text-amber-800",
  REFUNDED: "bg-red-100 text-red-800",
};
const pancakeColors: Partial<Record<AdminPancakeStatus["status"], string>> = {
  SYNCED: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  FAILED: "bg-destructive/10 text-destructive",
};

function Badge({ children, color }: { children: ReactNode; color?: string }) {
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider", color ?? "bg-muted text-muted-foreground")}>{children}</span>;
}

function Filters<T extends string>({ title, options, active, href, label }: {
  title: string;
  options: readonly T[];
  active: T;
  href: (value: T) => string;
  label: (value: T) => ReactNode;
}) {
  return (
    <nav aria-label={title} className="space-y-1.5">
      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{title}</p>
      <div className="flex flex-wrap gap-1">
        {options.map((value) => (
          <Link key={value} href={href(value)} prefetch={false} scroll={false} aria-current={active === value ? "page" : undefined}
            className={cn(filterChip, active === value ? "border-foreground bg-foreground text-background" : "border-border bg-background text-muted-foreground hover:text-foreground")}>
            {label(value)}
          </Link>
        ))}
      </div>
    </nav>
  );
}

function OrdersTable({ locale, status, payment, syncFilter }: { locale: string; status: string; payment: string; syncFilter: AdminPancakeFilter }) {
  const t = useTranslations("PancakeOrderSync");
  const dashboard = useTranslations("AdminDashboard");
  const queryClient = useQueryClient();
  const [cursors, setCursors] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deletedCount, setDeletedCount] = useState<number>();
  const cursor = cursors.at(-1);
  const date = useMemo(() => new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  }), [locale]);
  const reportTime = useMemo(() => new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }), [locale]);

  const ordersQuery = useQuery<AdminOrdersPage>({
    queryKey: [...queryKey, status, payment, syncFilter, cursor],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ status, payment, sync: syncFilter });
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(`${endpoint}?${params}`, { signal });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(t(body?.error === "syncFilterUnavailable" ? "filterUnavailable" : "loadOrdersFailed"));
      }
      return response.json();
    },
    staleTime: 15_000,
    refetchOnWindowFocus: false,
    refetchInterval: ({ state }) => state.data?.hasPendingSync ? 3_000 : false,
    placeholderData: keepPreviousData,
  });
  const { orders = [], nextCursor, currency } = ordersQuery.data ?? {};
  const eligible = orders.filter(order => order.pancake.canSync || canBulkDeleteOrder(order.orderStatus)).map(({ id }) => id);
  const selected = selectedIds.filter((id) => eligible.includes(id));
  const allSelected = eligible.length > 0 && selected.length === eligible.length;
  const selectedOrders = orders.filter(order => selected.includes(order.id));
  const canSync = selectedOrders.some(order => order.pancake.canSync);
  const canDelete = selectedOrders.length > 0 && selectedOrders.every(order => canBulkDeleteOrder(order.orderStatus));

  const sync = useMutation({
    mutationFn: async (ids: string[]): Promise<{ queued: number; skipped: number }> => {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "syncPancake", ids }),
      });
      if (!response.ok) throw new Error(t(response.status === 409 ? "selectionChanged" : "bulkFailed"));
      return response.json();
    },
    onSuccess: () => setSelectedIds([]),
    onSettled: async (_result, _error, ids) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        ...ids.map(id => queryClient.invalidateQueries({ queryKey: ["admin", "order", id, "pancake"] })),
      ]);
    },
  });

  const deletion = useMutation({
    mutationFn: async (ids: string[]): Promise<{ deleted: number }> => {
      const response = await fetch(endpoint, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!response.ok) {
        throw new Error(response.status === 409 ? "The selected orders changed. Close this dialog and refresh the list." : "Could not delete the selected orders.");
      }
      return response.json();
    },
    onMutate: () => setDeletedCount(undefined),
    onSuccess: async ({ deleted }) => {
      setConfirmOpen(false);
      setSelectedIds([]);
      setDeletedCount(deleted);
      if (cursors.length > 0 && deleted >= orders.length) setCursors((current) => current.slice(0, -1));
      await queryClient.invalidateQueries({ queryKey });
    },
  });

  function changeSelection(ids: string[]) {
    sync.reset();
    setDeletedCount(undefined);
    setSelectedIds(ids);
  }

  function changePage(next?: string) {
    changeSelection([]);
    setCursors((current) => next ? [...current, next] : current.slice(0, -1));
  }

  const selectionLocked = ordersQuery.isPlaceholderData || ordersQuery.isError || deletion.isPending || sync.isPending;

  return (
    <section className="space-y-3" aria-label="Orders">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <div role="status" className="text-sm text-muted-foreground">
          {sync.data ? <>
            {t("bulkQueued", { count: sync.data.queued })}{" "}
            {sync.data.skipped > 0 && t("bulkSkipped", { count: sync.data.skipped })}
          </> : deletedCount !== undefined ? `${deletedCount} ${deletedCount === 1 ? "order" : "orders"} deleted.` : t("selected", { count: selected.length })}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" className="gap-2 rounded-sm px-3 tracking-normal" disabled={!canSync || selectionLocked}
            aria-busy={sync.isPending} onClick={() => sync.mutate(selected)}>
            <RefreshCw className={cn("size-4", sync.isPending && "motion-safe:animate-spin")} aria-hidden />
            {t(sync.isPending ? "bulkWorking" : "bulkAction")}
          </Button>
          <Button type="button" size="sm" variant="destructive" className="gap-2 rounded-md px-3 tracking-normal" disabled={!canDelete || selectionLocked}
            onClick={() => { deletion.reset(); setConfirmOpen(true); }}>
            <Trash2 className="size-4" aria-hidden /> Delete selected
          </Button>
        </div>
      </div>

      {sync.isError && <p role="alert" className="text-sm text-destructive">{sync.error.message}</p>}

      {ordersQuery.isError && (
        <p role="alert" className="rounded-md border bg-card p-3 text-sm text-destructive">
          {ordersQuery.error.message} <button type="button" className="underline" onClick={() => void ordersQuery.refetch()}>{dashboard("retry")}</button>
        </p>
      )}

      {ordersQuery.isPending ? (
        <div aria-busy="true" role="status" aria-label="Loading orders" className="divide-y divide-border rounded-md border bg-card">
          {Array.from({ length: 8 }, (_, index) => <div key={index} className="p-3" aria-hidden><Skeleton className="h-6 w-full motion-reduce:animate-none" /></div>)}
        </div>
      ) : orders.length > 0 ? (
        <div className="overflow-x-auto rounded-md border bg-card" aria-busy={ordersQuery.isPlaceholderData}>
          <table className="min-w-[50rem] w-full divide-y divide-border text-sm">
            <thead className="bg-muted/40 text-[10px] uppercase tracking-wider">
              <tr>
                <th scope="col" className="w-10 px-3 py-2.5 text-left">
                  <input type="checkbox" aria-label={t("selectPage")} className={checkbox}
                    checked={allSelected} ref={(box) => { if (box) box.indeterminate = selected.length > 0 && !allSelected; }}
                    disabled={!eligible.length || selectionLocked} onChange={() => changeSelection(allSelected ? [] : eligible)} />
                </th>
                <th scope="col" className="px-3 py-2.5 text-left">Order Number</th>
                <th scope="col" className="px-3 py-2.5 text-left">Date</th>
                <th scope="col" className="px-3 py-2.5 text-left">Customer</th>
                <th scope="col" className="px-3 py-2.5 text-left">Total</th>
                <th scope="col" className="px-3 py-2.5 text-left">Payment</th>
                <th scope="col" className="px-3 py-2.5 text-left">Order Status</th>
                <th scope="col" className="px-3 py-2.5 text-left">{t("column")}</th>
                <th scope="col" className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {orders.map((order) => (
                <tr key={order.id} className={cn("hover:bg-muted/40", selected.includes(order.id) && "bg-primary/5")}>
                  <td className="px-3 py-2.5">
                    <input type="checkbox" aria-label={t("selectOrder", { number: order.orderNumber })} className={checkbox}
                      checked={selected.includes(order.id)} disabled={selectionLocked || !eligible.includes(order.id)}
                      onChange={(event) => changeSelection(event.target.checked ? [...selected, order.id] : selected.filter(id => id !== order.id))} />
                  </td>
                  <td className="px-3 py-2.5 text-xs font-semibold">
                    <Link href={`/${locale}/admin/orders/${order.id}`} prefetch={false} className="hover:text-primary hover:underline">#{order.orderNumber}</Link>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground">{date.format(new Date(order.createdAt))}</td>
                  <td className="px-3 py-2.5">
                    <div className="text-xs font-semibold">{order.customerName}</div>
                    <div className="text-[10px] text-muted-foreground">{order.customerPhone}</div>
                  </td>
                  <td className="px-3 py-2.5 text-xs font-semibold whitespace-nowrap">{formatPrice(Number(order.totalAmount), locale, currency)}</td>
                  <td className="px-3 py-2.5">
                    <Badge color={paymentColors[order.paymentStatus]}>{order.paymentStatus}</Badge>
                    <span className="mt-0.5 block text-[10px] uppercase text-muted-foreground">{order.paymentMethod}</span>
                    {order.transferReportedAt && (
                      <span className="mt-1 block text-[11px] font-medium text-amber-700">
                        Transfer reported · <time dateTime={order.transferReportedAt} title={order.transferReportedAt}>
                          {reportTime.format(new Date(order.transferReportedAt))} UTC+7
                        </time>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5"><Badge color={orderColors[order.orderStatus]}>{order.orderStatus}</Badge></td>
                  <td className="px-3 py-2.5">
                    <Link href={`/${locale}/admin/orders/${order.id}#linked-platforms-heading`} prefetch={false} className="inline-block hover:underline"
                      aria-label={t("statusDetails", { number: order.orderNumber, status: t(`status.${order.pancake.status}`) })}>
                      <Badge color={pancakeColors[order.pancake.status]}>
                        {order.pancake.status === "SYNCED" && <Check className="size-3 shrink-0" strokeWidth={3} aria-hidden />}
                        {t(`status.${order.pancake.status}`)}
                      </Badge>
                    </Link>
                    {!order.pancake.configured && order.pancake.status !== "UNAVAILABLE" &&
                      <Link href={`/${locale}/admin/integrations`} prefetch={false} className="block text-[10px] text-muted-foreground underline">{t("connectShop")}</Link>}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Link href={`/${locale}/admin/orders/${order.id}`} prefetch={false}
                      className="inline-flex items-center gap-0.5 text-xs hover:text-primary hover:underline">
                      Manage <ChevronRight className="size-3" aria-hidden />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !ordersQuery.isError && (
        <p className="rounded-md border bg-card p-8 text-center text-sm text-muted-foreground">{t("noMatchingOrders")}</p>
      )}

      {Boolean(cursors.length || nextCursor) && (
        <div className="flex items-center justify-end gap-2">
          <Button type="button" size="sm" variant="outline" disabled={!cursors.length || selectionLocked} onClick={() => changePage()}>
            <ChevronLeft className="size-4" aria-hidden /> Previous
          </Button>
          <span className="text-xs text-muted-foreground">Page {cursors.length + 1}</span>
          <Button type="button" size="sm" variant="outline" disabled={!nextCursor || selectionLocked} onClick={() => { if (nextCursor) changePage(nextCursor); }}>
            Next <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
      )}

      <Dialog open={confirmOpen} onOpenChange={(open) => { if (!deletion.isPending) setConfirmOpen(open); }}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Delete {selected.length} {selected.length === 1 ? "order" : "orders"}?</DialogTitle>
            <DialogDescription>Processing orders will be cancelled and their reserved stock will be returned. Auria keeps order and payment records for reference.</DialogDescription>
          </DialogHeader>
          {deletion.error && <p role="alert" className="text-sm text-destructive">{deletion.error.message}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline"
              className="rounded-md border-border px-3 text-foreground tracking-normal focus-visible:ring-offset-0"
              disabled={deletion.isPending} onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button type="button" size="sm" variant="destructive" className="rounded-md px-3 tracking-normal"
              disabled={!canDelete || selectionLocked} onClick={() => deletion.mutate(selected)}>
              {deletion.isPending ? "Deleting…" : selected.length === 1 ? "Delete order" : "Delete orders"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function OrdersClient({ locale }: { locale: string }) {
  const t = useTranslations("AdminPaymentReconciliation");
  const dashboard = useTranslations("AdminDashboard");
  const pancake = useTranslations("PancakeOrderSync");
  const search = useSearchParams();
  const status = ADMIN_ORDER_STATUSES.find((value) => value === search.get("status")) ?? "ALL";
  const payment = ADMIN_PAYMENT_STATUSES.find((value) => value === search.get("payment")) ?? "ALL";
  const sync = ADMIN_PANCAKE_FILTERS.find((value) => value === search.get("sync")) ?? "ALL";

  function filtersHref(change: Partial<Record<"status" | "payment" | "sync", string>>) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ status, payment, sync, ...change })) {
      if (value !== "ALL") params.set(key, value);
    }
    const query = params.toString();
    return `/${locale}/admin/orders${query ? `?${query}` : ""}`;
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="mb-1 font-sans text-2xl font-semibold">Order Management</h1>
          <p className="text-xs text-muted-foreground">Fulfill orders, adjust shipping statuses and log payment captures.</p>
        </div>
        <Link href={`/${locale}/admin/finance/reconciliation`} className="inline-flex min-h-8 items-center rounded-sm border px-2.5 text-xs font-semibold text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2">
          {t("title")}
        </Link>
      </header>
      <div className="flex flex-wrap gap-x-6 gap-y-3 border-b pb-3">
        <Filters title={dashboard("statusSection")} options={ADMIN_ORDER_STATUSES} active={status} href={status => filtersHref({ status })}
          label={value => value === "ALL" ? t("filters.all") : dashboard(`statuses.${value}`)} />
        <Filters title={dashboard("paymentSection")} options={ADMIN_PAYMENT_STATUSES} active={payment} href={payment => filtersHref({ payment })}
          label={value => value === "ALL" ? t("filters.all") : dashboard(`payments.${value}`)} />
        <Filters title={pancake("column")} options={ADMIN_PANCAKE_FILTERS} active={sync} href={sync => filtersHref({ sync })}
          label={value => value === "ALL" ? t("filters.all") : <>
            {value === "SYNCED" && <Check className="size-3.5 shrink-0 text-green-600" strokeWidth={3} aria-hidden />}
            {pancake(`status.${value}`)}
          </>} />
      </div>
      <OrdersTable key={`${status}:${payment}:${sync}`} locale={locale} status={status} payment={payment} syncFilter={sync} />
    </div>
  );
}
