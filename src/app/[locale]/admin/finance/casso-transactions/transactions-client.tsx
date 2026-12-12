"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  cassoDateLimits, cassoTimeZone, type CassoPullResult, type CassoSavedConnection, type CassoTransactionPage,
} from "@/lib/casso-transactions";

const api = "/api/admin/finance/casso-transactions";
const queryKey = ["admin", "finance", "casso-transactions"];
const cell = "px-3 py-2 align-top";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(typeof body?.error === "string" ? body.error : "requestFailed");
  return body;
}

export function CassoTransactionsClient() {
  const t = useTranslations("AdminCassoTransactions");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [selection, setSelection] = useState("");
  const [page, setPage] = useState(0);
  const { today, earliest, lastWeek } = cassoDateLimits();

  const directory = useQuery({
    queryKey: [...queryKey, "connections"],
    queryFn: ({ signal }) => requestJson<{ connections: CassoSavedConnection[] }>(api, { signal }),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const groups = directory.data?.connections.map((connection, index) => {
    const label = connection.label ?? t("connection", { number: index + 1 });
    const options = [
      { value: connection.id, accountKey: "", label: connection.accounts.length ? t("allAccounts") : label },
      ...connection.accounts.map((account) => ({
        value: `${connection.id}:${account.key}`,
        accountKey: account.key,
        label: [account.bankName, account.accountNumber, account.label].filter(Boolean).join(" · "),
      })),
    ];
    return { connection, label, options };
  }) ?? [];
  const group = groups.find(({ options }) => options.some(({ value }) => value === selection)) ?? groups[0];
  const option = group?.options.find(({ value }) => value === selection) ?? group?.options[0];
  const connectionId = group?.connection.id;
  const accountKey = option?.accountKey;

  const history = useQuery({
    queryKey: [...queryKey, "saved", connectionId, accountKey, page],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ connectionId: connectionId!, page: String(page) });
      if (accountKey) params.set("account", accountKey);
      return requestJson<CassoTransactionPage>(`${api}?${params}`, { signal });
    },
    enabled: Boolean(connectionId),
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
  const pull = useMutation({
    mutationFn: (params: { connectionId: string; fromDate: string; toDate: string }) => requestJson<CassoPullResult>(api, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params),
    }),
    networkMode: "always",
    retry: false,
    onSuccess: () => {
      setPage(0);
      return queryClient.invalidateQueries({ queryKey });
    },
  });

  function fetchTransactions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!connectionId || pull.isPending) return;
    const dates = new FormData(event.currentTarget);
    pull.mutate({ connectionId, fromDate: String(dates.get("fromDate")), toDate: String(dates.get("toDate")) });
  }

  const date = new Intl.DateTimeFormat(locale, { timeZone: cassoTimeZone, dateStyle: "short", timeStyle: "short" });
  const formatDate = (value: string) => /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value)) ? date.format(new Date(value)) : value;
  const pullErrorKey = pull.error ? `errors.${pull.error.message}` : "errors.requestFailed";

  return (
    <section className="space-y-3">
      <header>
        <h1 className="font-sans text-2xl font-semibold">{t("title")}</h1>
      </header>

      {directory.isPending && <Skeleton className="h-24 w-full rounded-sm" aria-label={t("loading")} />}
      {directory.isError && (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
          <span>{t("errors.loadFailed")}</span>
          <Button type="button" size="xs" variant="outline" onClick={() => void directory.refetch()}>{t("retry")}</Button>
        </div>
      )}
      {directory.isSuccess && !groups.length && <p className="text-sm text-muted-foreground">{t("noConnections")}</p>}

      {connectionId && (
        <>
          <form onSubmit={fetchTransactions} className="flex flex-wrap items-end gap-2 border bg-background p-3">
            <div className="grid w-full gap-1 text-xs font-medium lg:max-w-sm">
              <label htmlFor="casso-bank-account">{t("account")}</label>
              <select
                id="casso-bank-account"
                value={option?.value}
                onChange={(event) => { setSelection(event.target.value); setPage(0); }}
                className="h-9 min-w-0 rounded-sm border border-input bg-background px-2 text-sm"
              >
                {groups.map(({ connection, label, options }) => (
                  <optgroup key={connection.id} label={label}>
                    {options.map((account) => <option key={account.value} value={account.value}>{account.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <label className="grid min-w-32 flex-1 gap-1 text-xs font-medium sm:flex-none">
              {t("fromDate")}
              <Input type="date" name="fromDate" min={earliest} max={today} defaultValue={lastWeek} required className="h-9 rounded-sm" />
            </label>
            <label className="grid min-w-32 flex-1 gap-1 text-xs font-medium sm:flex-none">
              {t("toDate")}
              <Input type="date" name="toDate" min={earliest} max={today} defaultValue={today} required className="h-9 rounded-sm" />
            </label>
            <Button type="submit" className="h-9 w-full rounded-sm sm:w-auto" disabled={pull.isPending}>
              {pull.isPending ? t("fetching") : t("fetchTransactions")}
            </Button>
          </form>

          <div className="space-y-1 text-xs text-muted-foreground">
            <p>{t("pullHint")}</p>
            {!group.connection.accounts.length && <p>{t("firstFetch")}</p>}
            {group.connection.lastFetchedAt && <p>{t("lastFetched", { date: formatDate(group.connection.lastFetchedAt) })}</p>}
            {pull.variables?.connectionId === connectionId && pull.isSuccess && (
              <p role="status">{t("saved", { received: pull.data.received, added: pull.data.added })}</p>
            )}
            {pull.variables?.connectionId === connectionId && pull.isError && (
              <p className="text-destructive" role="alert">{t(t.has(pullErrorKey) ? pullErrorKey : "errors.requestFailed")}</p>
            )}
          </div>

          <div className="overflow-x-auto border bg-background" aria-busy={history.isFetching}>
            <table className="w-full min-w-[600px] text-left text-xs">
              <caption className="sr-only">{t("savedTransactions")}</caption>
              <thead className="border-b bg-muted/40 text-muted-foreground">
                <tr>
                  {(["bookedAt", "account", "description", "reference", "amount"] as const).map((key) => (
                    <th key={key} scope="col" className={cell}>{t(key)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {history.isPending && [0, 1, 2].map((row) => (
                  <tr key={row} aria-hidden>{[0, 1, 2, 3, 4].map((field) => <td key={field} className={cell}><Skeleton className="h-5 w-full rounded-sm" /></td>)}</tr>
                ))}
                {history.isError && (
                  <tr><td colSpan={5} className={cell}>
                    <div className="flex flex-wrap items-center gap-2" role="alert">
                      {t("errors.loadFailed")}
                      <Button type="button" size="xs" variant="outline" onClick={() => void history.refetch()}>{t("retry")}</Button>
                    </div>
                  </td></tr>
                )}
                {history.isSuccess && !history.data.transactions.length && (
                  <tr><td colSpan={5} className={`${cell} text-muted-foreground`}>{t("empty")}</td></tr>
                )}
                {history.data?.transactions.map((transaction) => (
                  <tr key={transaction.id}>
                    <td className={`${cell} whitespace-nowrap tabular-nums`}>{transaction.bookedAt ? formatDate(transaction.bookedAt) : "—"}</td>
                    <td className={`${cell} whitespace-nowrap font-mono`}>{transaction.accountNumber ?? "—"}</td>
                    <td className={`${cell} min-w-40 break-words`}>{transaction.description ?? "—"}</td>
                    <td className={`${cell} max-w-40 break-words font-mono`}>{transaction.reference ?? "—"}</td>
                    <td className={`${cell} whitespace-nowrap tabular-nums`}>
                      {transaction.amount ?? "—"}{transaction.currency ? ` ${transaction.currency}` : ""}
                      {transaction.direction && <div className="text-muted-foreground">{t(transaction.direction)}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(page > 0 || history.data?.hasNextPage) && (
            <div className="flex justify-end gap-2">
              <Button type="button" size="xs" variant="outline" disabled={!page || history.isFetching} onClick={() => setPage(page - 1)}>{t("previous")}</Button>
              <Button type="button" size="xs" variant="outline" disabled={!history.data?.hasNextPage || history.isFetching} onClick={() => setPage(page + 1)}>{t("next")}</Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
