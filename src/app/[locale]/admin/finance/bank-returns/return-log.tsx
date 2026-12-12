"use client";

import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { BankAppReturnLogPage } from "@/lib/bank-app-return-log";

const columns = ["time", "outcome", "order", "destination"] as const;
const cell = "px-3 py-2 align-top";

export function BankReturnLog() {
  const t = useTranslations("AdminBankAppReturns");
  const locale = useLocale();
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const formatDate = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });
  const log = useQuery<BankAppReturnLogPage>({
    queryKey: ["admin", "finance", "bank-returns", cursor],
    queryFn: async ({ signal }) => {
      const query = cursor ? `?${new URLSearchParams({ cursor })}` : "";
      const response = await fetch(`/api/admin/finance/bank-returns${query}`, { signal });
      if (!response.ok) throw new Error("Could not load bank app returns");
      return response.json();
    },
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
  const next = log.data?.nextCursor;

  return (
    <section className="space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-sans text-2xl font-semibold">{t("title")}</h1>
        <Button type="button" size="xs" variant="outline" disabled={log.isFetching} onClick={() => void log.refetch()}>{t("refresh")}</Button>
      </header>
      <div className="overflow-x-auto border bg-background" aria-busy={log.isFetching}>
        <table className="w-full min-w-[560px] text-left text-xs">
          <thead className="border-b bg-muted/40 text-muted-foreground">
            <tr>{columns.map((column) => <th key={column} scope="col" className={cell}>{t(column)}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-border">
            {log.isPending && [0, 1, 2].map((row) => (
              <tr key={row} aria-hidden>{columns.map((column) => <td key={column} className={cell}><Skeleton className="h-4 w-full rounded-sm" /></td>)}</tr>
            ))}
            {log.isError && <tr><td colSpan={columns.length} className={cell} role="alert">{t("loadFailed")}</td></tr>}
            {log.isSuccess && !log.data.entries.length && <tr><td colSpan={columns.length} className={`${cell} text-muted-foreground`}>{t("empty")}</td></tr>}
            {log.data?.entries.map((entry) => (
              <tr key={entry.id}>
                <td className={`${cell} whitespace-nowrap tabular-nums`}>{formatDate.format(new Date(entry.createdAt))}</td>
                <td className={cell}>{t(`outcomes.${entry.outcome}`)}</td>
                <td className={cell}>
                  {entry.orderId ? <Link href={`/${locale}/admin/orders/${encodeURIComponent(entry.orderId)}`} className="break-all text-primary hover:underline">{entry.orderNumber ?? entry.orderId}</Link> : "—"}
                </td>
                <td className={`${cell} whitespace-nowrap font-mono`}>{entry.destination}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(cursor || next) && (
        <div className="flex justify-end gap-2">
          <Button type="button" size="xs" variant="outline" disabled={!cursor || log.isFetching} onClick={() => setCursors((current) => current.slice(0, -1))}>{t("previous")}</Button>
          <Button type="button" size="xs" variant="outline" disabled={!next || log.isFetching} onClick={() => next && setCursors((current) => [...current, next])}>{t("next")}</Button>
        </div>
      )}
    </section>
  );
}
