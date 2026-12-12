"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Check, Code2, Copy } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  vietQrLogFilters,
  type VietQrLogEntry,
  type VietQrLogPage,
} from "@/lib/vietqr-reconciliation";

const cell = "px-3 py-2 align-top";
const empty = "—";

function formatPayloadText(entry: VietQrLogEntry): string {
  if (entry.payload !== null) {
    try {
      return JSON.stringify(JSON.parse(entry.payload), null, 2);
    } catch {
      return entry.payload;
    }
  }

  const { payload: _payload, ...record } = entry;
  return JSON.stringify(record, null, 2);
}

export function ReconciliationClient({ locale }: { locale: string }) {
  const t = useTranslations("AdminPaymentReconciliation");
  const [filters, setFilters] = useState({ reference: "", result: "all" });
  const [cursors, setCursors] = useState<string[]>([]);
  const [selectedEntry, setSelectedEntry] = useState<VietQrLogEntry | null>(null);
  const [copied, setCopied] = useState(false);
  const cursor = cursors.at(-1);
  const date = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "medium" });
  const formatDate = (value: string) => date.format(new Date(value));

  const logs = useQuery<VietQrLogPage>({
    queryKey: ["admin", "finance", "vietqr-reconciliation", filters, cursor],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams(filters);
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(`/api/admin/finance/reconciliation?${params}`, { signal });
      if (!response.ok) throw new Error("Could not load payment reconciliation records");
      return response.json();
    },
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setCursors([]);
    setFilters({ reference: String(form.get("reference") ?? "").trim(), result: String(form.get("result") ?? "all") });
  }

  async function copyPayload(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  }

  const next = logs.data?.nextCursor;
  const formattedSelectedPayload = selectedEntry ? formatPayloadText(selectedEntry) : "";

  return (
    <section className="space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="mb-1 font-sans text-2xl font-semibold">{t("title")}</h1>
          <p className="text-xs text-muted-foreground">{t("description")}</p>
        </div>
        <Link href={`/${locale}/admin/orders`} className={buttonVariants({ size: "xs", variant: "outline" })}>{t("orders")}</Link>
      </header>

      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 flex-1 gap-1 text-xs font-medium sm:flex-none">
          {t("reference")}
          <Input type="search" name="reference" className="h-9 rounded-lg px-2.5 sm:w-72" maxLength={160} />
        </label>
        <div className="grid gap-1 text-xs font-medium">
          <label htmlFor="reconciliation-result">{t("result")}</label>
          <select id="reconciliation-result" name="result" className="h-9 rounded-lg border border-input bg-white px-2.5 text-sm">
            {vietQrLogFilters.map((value) => <option key={value} value={value}>{t(`filters.${value}`)}</option>)}
          </select>
        </div>
        <Button type="submit" size="xs" className="h-9 rounded-lg px-3.5">{t("search")}</Button>
        <Button type="button" size="xs" variant="outline" className="h-9 rounded-lg px-3.5" disabled={logs.isFetching}
          onClick={() => void logs.refetch()}>{t("refresh")}</Button>
      </form>

      <div className="overflow-x-auto rounded-xl border bg-card" aria-busy={logs.isFetching}>
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="border-b bg-muted/40 text-muted-foreground">
            <tr>{(["received", "transfer", "order", "amount", "result", "payload"] as const).map((column) => (
              <th key={column} scope="col" className={cell}>{t(column)}</th>
            ))}</tr>
          </thead>
          <tbody className="divide-y divide-border">
            {logs.isPending && Array.from({ length: 5 }, (_, index) => (
              <tr key={index} aria-hidden>{Array.from({ length: 6 }, (_, field) => (
                <td key={field} className={cell}><Skeleton className="h-7 w-full" /></td>
              ))}</tr>
            ))}
            {logs.isError && <tr><td colSpan={6} className={cell} role="alert">{t("loadFailed")}</td></tr>}
            {logs.isSuccess && !logs.data.entries.length && <tr><td colSpan={6} className={cell}>{t("empty")}</td></tr>}
            {logs.data?.entries.map((entry) => (
              <tr key={entry.id}>
                <td className={cell}>
                  <div className="whitespace-nowrap tabular-nums">{formatDate(entry.createdAt)}</div>
                  {entry.bankReceivedAt && <div className="whitespace-nowrap text-muted-foreground">
                    {t("bankTime", { time: formatDate(entry.bankReceivedAt) })}</div>}
                </td>
                <td className={cell}>
                  <div className="max-w-48 break-all font-mono">{entry.transactionId ?? empty}</div>
                  {entry.eventId && <div className="max-w-48 break-all text-muted-foreground">{t("event", { id: entry.eventId })}</div>}
                  {entry.messageId && <div className="max-w-48 break-all text-muted-foreground">{t("message", { id: entry.messageId })}</div>}
                  <div className="text-muted-foreground">
                    {[entry.source, entry.bankCode, entry.accountLastFour && `••••${entry.accountLastFour}`].filter(Boolean).join(" · ")}
                  </div>
                </td>
                <td className={cell}>
                  {entry.orderId && entry.orderNumber ? (
                    <Link className="break-all text-primary underline" href={`/${locale}/admin/orders/${entry.orderId}`}>{entry.orderNumber}</Link>
                  ) : <span className="break-all">{entry.orderReference ?? empty}</span>}
                  {entry.orderReference && entry.orderNumber && entry.orderReference !== entry.orderNumber && (
                    <div className="break-all text-muted-foreground">{entry.orderReference}</div>
                  )}
                </td>
                <td className={`${cell} whitespace-nowrap tabular-nums`}>
                  {entry.amount === null ? empty : `${entry.amount} ${entry.currency ?? ""}`}
                  {entry.expectedAmount !== null && <div className="text-muted-foreground">
                    {t("expected", { value: entry.expectedAmount })}</div>}
                </td>
                <td className={cell}>
                  <code className={entry.httpStatus >= 400 ? "text-destructive" : "text-primary"}>{entry.outcome}</code>
                  <div className="whitespace-nowrap text-muted-foreground">
                    {[`HTTP ${entry.httpStatus}`, entry.paymentStatus, entry.test ? t("filters.test") : null].filter(Boolean).join(" · ")}
                  </div>
                </td>
                <td className={cell}>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-7 gap-1 rounded-lg px-2.5 text-xs"
                    onClick={() => {
                      setCopied(false);
                      setSelectedEntry(entry);
                    }}
                  >
                    <Code2 className="size-3.5" aria-hidden="true" />
                    {t("viewPayload")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {logs.isPending && <span role="status" className="sr-only">{t("loading")}</span>}

      {(cursor || next) && <div className="flex items-center justify-end gap-2">
        <Button type="button" size="xs" variant="outline" disabled={!cursor || logs.isPlaceholderData}
          onClick={() => setCursors((current) => current.slice(0, -1))}>{t("previous")}</Button>
        <Button type="button" size="xs" variant="outline" disabled={!next || logs.isPlaceholderData}
          onClick={() => next && setCursors((current) => [...current, next])}>{t("next")}</Button>
      </div>}

      <Dialog
        open={Boolean(selectedEntry)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedEntry(null);
            setCopied(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          {selectedEntry && (
            <>
              <DialogHeader className="pr-8">
                <DialogTitle className="flex flex-wrap items-center gap-2">
                  <span>{t("payloadTitle")}</span>
                  <code className={`rounded-md px-2 py-0.5 text-xs font-semibold ${selectedEntry.httpStatus >= 400 ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"}`}>
                    {selectedEntry.outcome} · HTTP {selectedEntry.httpStatus}
                  </code>
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {[
                    formatDate(selectedEntry.createdAt),
                    selectedEntry.source,
                    selectedEntry.transactionId,
                    selectedEntry.orderNumber ?? selectedEntry.orderReference,
                  ].filter(Boolean).join(" · ")}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                <div className="space-y-1 rounded-lg border border-border/75 bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                  <div className="break-all">
                    <span className="font-semibold text-foreground/80">{t("payloadHash")}: </span>
                    <span className="font-mono">{selectedEntry.payloadHash}</span>
                  </div>
                  {selectedEntry.deliveryKey && (
                    <div className="break-all">
                      <span className="font-semibold text-foreground/80">{t("deliveryKey")}: </span>
                      <span className="font-mono">{selectedEntry.deliveryKey}</span>
                    </div>
                  )}
                </div>

                {selectedEntry.payload === null && (
                  <p className="text-xs text-muted-foreground">
                    {t("payloadUnavailable")}
                  </p>
                )}

                <div className="relative">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="absolute top-2.5 right-2.5 h-7 gap-1 rounded-lg bg-white px-2.5 text-xs"
                    onClick={() => void copyPayload(formattedSelectedPayload)}
                  >
                    {copied ? (
                      <>
                        <Check className="size-3.5" aria-hidden="true" />
                        {t("copiedPayload")}
                      </>
                    ) : (
                      <>
                        <Copy className="size-3.5" aria-hidden="true" />
                        {t("copyPayload")}
                      </>
                    )}
                  </Button>
                  <pre className="max-h-[55vh] overflow-auto rounded-xl border border-border/75 bg-muted/40 p-3.5 pr-28 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap break-all">
                    {formattedSelectedPayload}
                  </pre>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
