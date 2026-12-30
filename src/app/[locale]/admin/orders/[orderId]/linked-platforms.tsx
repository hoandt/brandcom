"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Check, Link2, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { PancakeSummary } from "@/lib/pancake-orders";

const operations = { CREATE: "Create order", UPDATE: "Update order", CANCEL: "Cancel order" };
const quickLinkClass = cn(buttonVariants({ variant: "outline", size: "xs" }), "h-auto min-h-8 max-w-full gap-1.5 rounded-md px-3 py-1 text-left whitespace-normal tracking-normal");
const messages: Record<string, string> = {
  CREATE_UNCERTAIN: "Pancake may have received the order. Check for a matching order before trying again.",
  NOT_FOUND: "No matching order was confirmed. Search again or enter its Pancake order ID.",
  REFERENCE_MISMATCH: "The Pancake order ID does not match this Auria order number.",
  AMBIGUOUS_MATCH: "More than one Pancake order has this Auria reference. Enter the correct Pancake order ID to confirm it.",
  SEARCH_INCOMPLETE: "The search returned too many results to confirm a match. Enter the Pancake order ID.",
  ORDER_ALREADY_LINKED: "This Pancake order is already linked to another Auria order.",
  ORDER_TOTAL_MISMATCH: "The linked order’s shipping fee or discount differs from Auria. Resync to send the amounts from Auria.",
  PAYMENT_MISMATCH: "The shipping fee and discount match. Pancake still shows a different COD or payment amount.",
  REQUEST_REJECTED: "Pancake rejected the request. Check the shop key, matching product SKUs and order details.",
  UNAVAILABLE: "Pancake could not be reached. Try again.",
  UNSUPPORTED_CURRENCY: "Pancake sync currently supports VND orders.",
  UNSUPPORTED_STATUS: "This Auria order status cannot be sent to Pancake.",
  RESPONSE_MISMATCH: "Pancake returned different order details. Check the order in Pancake before retrying.",
  ORDER_MISSING: "The Auria order could not be loaded.",
  WAREHOUSE_UNMAPPED: "This order has a missing Pancake warehouse mapping. Map its Auria warehouse, then retry.",
  WAREHOUSE_SPLIT: "This order’s allocations point to more than one Pancake warehouse. Pancake accepts one warehouse per order.",
};

const localizedErrorKeys: Record<string, string | undefined> = {
  ORDER_CLOSED: "remoteOrderClosed",
  INVALID_ORDER: "retryOrderValidation",
  INVALID_AMOUNT: "invalidAmount",
  INVALID_ITEMS: "invalidItems",
  ITEM_TOTAL_MISMATCH: "itemTotalMismatch",
};

function QuickActions({ data, locale, orderId }: { data: PancakeSummary; locale: string; orderId: string }) {
  if (data.status !== "FAILED" || !data.shopId || !data.configured) return null;
  const { shopId, quickActions, errorCode } = data;
  const actions: { label: string; href: string }[] = [];
  const warehouseHref = (warehouseId?: string) => {
    const params = new URLSearchParams({ warehouseShop: String(shopId), orderId });
    if (warehouseId) params.set("warehouseId", warehouseId);
    return `/${locale}/admin/integrations?${params}`;
  };
  for (const warehouse of quickActions?.warehouses ?? []) {
    actions.push({
      label: `${errorCode === "WAREHOUSE_SPLIT" ? "Review" : "Map"} ${warehouse.name}`,
      href: warehouseHref(warehouse.id),
    });
  }
  if (quickActions?.fallback) {
    actions.push({ label: errorCode === "WAREHOUSE_SPLIT" ? "Review fallback warehouse" : "Set fallback warehouse", href: warehouseHref("fallback") });
  }
  if (["WAREHOUSE_UNMAPPED", "WAREHOUSE_SPLIT"].includes(errorCode ?? "") && !actions.length) {
    actions.push({ label: "Review warehouse mappings", href: warehouseHref() });
  }
  for (const { sku, mapped } of quickActions?.products ?? []) {
    const params = new URLSearchParams({ shopId: String(shopId), sku, orderId });
    actions.push({ label: `${mapped ? "Review" : "Map"} SKU ${sku}`, href: `/${locale}/admin/pancake-products?${params}` });
  }
  if (errorCode === "REQUEST_REJECTED" || errorCode === "UNAVAILABLE") {
    actions.push({ label: "Open Pancake shop settings", href: `/${locale}/admin/integrations?${new URLSearchParams({ orderId })}#pancake-shop-${shopId}` });
  }
  const retiredSkus = quickActions?.retiredSkus ?? [];
  if (!actions.length && !retiredSkus.length) return null;
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-2.5">
      <p className="text-xs font-semibold">Quick actions</p>
      <div className="flex flex-wrap gap-1.5">
        {actions.map(action => <Link key={action.href} href={action.href} prefetch={false} className={quickLinkClass}>
          {action.label} <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
        </Link>)}
      </div>
      {retiredSkus.length > 0 && <p className="text-xs text-muted-foreground">
        Removed from the Auria catalog. Check the original Pancake SKU for {retiredSkus.join(", ")}.
      </p>}
    </div>
  );
}

export function LinkedPlatforms({ orderId, locale, cancelled }: { orderId: string; locale: string; cancelled: boolean }) {
  const t = useTranslations("PancakeOrderSync");
  const base = `/api/admin/orders/${orderId}/pancake`;
  const key = ["admin", "order", orderId, "pancake"];
  const queryClient = useQueryClient();
  const [remoteId, setRemoteId] = useState("");
  const query = useQuery<PancakeSummary>({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const response = await fetch(base, { signal });
      if (!response.ok) throw new Error("Could not load Pancake sync status.");
      return response.json();
    },
    staleTime: 10_000,
    refetchOnWindowFocus: false,
    refetchInterval: ({ state }) => state.data?.status === "PENDING" ? 3_000 : false,
  });
  const action = useMutation({
    mutationFn: async (action: "sync" | "verify") => {
      const response = await fetch(base, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(action === "verify" && remoteId.trim() && { pancakeOrderId: remoteId.trim() }) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Could not start Pancake sync.");
      if (data.result === "NOT_AVAILABLE") throw new Error("A check is already running. Refresh the status shortly.");
    },
    onSettled: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: key }),
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }),
    ]),
  });
  const data = query.data;
  const isSyncing = data?.status === "PENDING" || (action.isPending && action.variables === "sync");
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
  const showsSync = data && data.status !== "VERIFY" && (!cancelled || data.linkedOrderId);
  const needsReview = data?.linkedOrderId && ["ORDER_TOTAL_MISMATCH", "PAYMENT_MISMATCH"].includes(data.errorCode ?? "");
  const displayStatus = isSyncing ? "PENDING" : needsReview ? "LINKED_REVIEW" : data?.status ?? "NOT_SYNCED";
  const errorCode = data?.errorCode ?? "";
  const messageKey = localizedErrorKeys[errorCode];
  const syncMessage = messageKey ? t(messageKey) : messages[errorCode];

  return (
    <section aria-labelledby="linked-platforms-heading" className="space-y-3 border bg-card p-3 print:hidden">
      <h3 id="linked-platforms-heading" className="border-b pb-2 text-xs font-bold uppercase tracking-widest">Linked platforms</h3>
      {query.isPending && <Skeleton className="h-12 w-full" aria-label="Loading Pancake sync status" />}
      {query.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span>Could not load Pancake sync status.</span>
          <button type="button" onClick={() => void query.refetch()} className="font-medium underline">Retry</button>
        </div>
      )}
      {data && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
              <Link2 className="size-4" aria-hidden /> Pancake POS
              <span className={cn("inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs", {
                "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300": displayStatus === "SYNCED",
                "bg-amber-100 text-amber-900": displayStatus === "PENDING" || displayStatus === "VERIFY",
                "bg-red-100 text-red-800": displayStatus === "FAILED" || displayStatus === "LINKED_REVIEW",
                "bg-muted text-muted-foreground": displayStatus === "NOT_SYNCED" || displayStatus === "SKIPPED",
              })} role="status">
                {displayStatus === "SYNCED" && <Check className="size-3.5 shrink-0" strokeWidth={3} aria-hidden />}
                {t(`status.${displayStatus}`)}
              </span>
            </div>
            {data.configured && showsSync && (
              <Button type="button" size="xs" variant="outline" className="rounded-md tracking-normal"
                aria-busy={isSyncing} disabled={isSyncing || action.isPending} onClick={() => action.mutate("sync")}>
                {isSyncing && <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />}
                {isSyncing ? "Syncing…" : data.linkedOrderId ? "Resync" : data.status === "FAILED" ? "Retry sync" : "Sync to Pancake"}
              </Button>
            )}
          </div>
          {(data.linkedOrderId || data.lastAttemptAt || data.lastSyncedAt) && (
            <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
              {data.shopId && <div><dt className="text-muted-foreground">Shop ID</dt><dd className="font-mono">{data.shopId}</dd></div>}
              {data.linkedOrderId && <div><dt className="text-muted-foreground">Pancake order ID</dt><dd className="font-mono">{data.linkedOrderId}</dd></div>}
              {data.lastAttemptAt && <div><dt className="text-muted-foreground">Last attempt</dt><dd>{date.format(new Date(data.lastAttemptAt))}{data.operation && ` · ${operations[data.operation]}`}</dd></div>}
              {data.lastSyncedAt && <div><dt className="text-muted-foreground">Last synced</dt><dd>{date.format(new Date(data.lastSyncedAt))}</dd></div>}
            </dl>
          )}
          {!data.configured && <p className="text-xs text-muted-foreground">
            {data.shopUnavailable ? "Reconnect this order’s Pancake shop in " : "Connect a Pancake shop in "}
            <Link className="underline" href={`/${locale}/admin/integrations`}>Integrations</Link>.
          </p>}
          {data.status === "SKIPPED" && <p className="text-xs text-muted-foreground">The order was cancelled before it synced.</p>}
          {!isSyncing && syncMessage && <p className="text-sm text-muted-foreground">{syncMessage}</p>}
          <QuickActions data={data} locale={locale} orderId={orderId} />
          {data.configured && data.status === "VERIFY" && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); action.mutate("verify"); }}>
              <label className="grid gap-1 text-xs text-muted-foreground">
                Pancake order ID (optional)
                <input className="h-8 rounded-md border bg-background px-2 text-sm text-foreground"
                  autoComplete="off" maxLength={128} value={remoteId} onChange={event => setRemoteId(event.target.value)} />
              </label>
              <Button type="submit" size="xs" variant="outline" className="rounded-md tracking-normal" disabled={action.isPending}>
                {action.isPending ? "Checking…" : "Check Pancake"}
              </Button>
            </form>
          )}
          {action.error && <p role="alert" className="text-sm text-destructive">{action.error.message}</p>}
        </div>
      )}
    </section>
  );
}
