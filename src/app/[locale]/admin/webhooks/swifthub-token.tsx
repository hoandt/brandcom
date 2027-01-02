"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { brandConfig } from "@/lib/brand-config";

const endpoint = "/api/admin/webhooks/swifthub-token";
const queryKey = ["admin", "webhooks", "swifthub-token"] as const;
type TokenStatus = { version: string | null };

export function SwiftHubToken() {
  const t = useTranslations("SwiftHubToken");
  const client = useQueryClient();
  const [issued, setIssued] = useState<{ token: string; version: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const status = useQuery({
    queryKey, staleTime: 30_000, refetchOnWindowFocus: false,
    queryFn: async ({ signal }): Promise<TokenStatus> => {
      const response = await fetch(endpoint, { signal, cache: "no-store" });
      if (!response.ok) throw new Error("unavailable");
      return response.json();
    },
  });
  const change = useMutation({
    retry: false,
    mutationFn: async (method: "POST" | "DELETE"): Promise<TokenStatus> => {
      const response = await fetch(endpoint, { method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: status.data?.version ?? null }) });
      if (!response.ok) throw new Error(response.status === 409 ? "conflict" : "unavailable");
      const result: TokenStatus & { token?: string } = await response.json();
      setIssued(result.token && result.version ? { token: result.token, version: result.version } : null);
      setCopied(false);
      return { version: result.version };
    },
    onSuccess: value => client.setQueryData(queryKey, value),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });

  return (
    <section className="space-y-3 rounded-sm border bg-card p-4">
      <h2 className="font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("purpose")} <code>orders:read</code></p>
      <label className="grid gap-1 text-sm font-medium">{t("url")}
        <Input readOnly value={new URL("/api/orders/", brandConfig.siteUrl).href + "{orderId}"} onFocus={event => event.target.select()} />
      </label>
      {status.isPending ? <Skeleton className="h-9 w-40" aria-label={t("loading")} /> : status.isError ? (
        <p role="alert">{t("unavailable")} <Button type="button" variant="outline" size="sm" onClick={() => void status.refetch()}>{t("retry")}</Button></p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={change.isPending} onClick={() => {
            if (!status.data.version || window.confirm(t("replaceConfirm"))) change.mutate("POST");
          }}>{t(status.data.version ? "rotate" : "create")}</Button>
          {status.data.version && <Button type="button" size="sm" variant="outline" disabled={change.isPending}
            onClick={() => { if (window.confirm(t("revokeConfirm"))) change.mutate("DELETE"); }}>{t("revoke")}</Button>}
        </div>
      )}
      {issued && issued.version === status.data?.version && (
        <div className="space-y-2">
          <label className="grid gap-1 text-sm">{t("once")}
            <Input type="password" autoComplete="off" readOnly value={issued.token} onFocus={event => event.target.select()} />
          </label>
          <Button type="button" size="sm" variant="outline" onClick={async event => {
            const field = event.currentTarget.parentElement?.querySelector("input");
            try { await navigator.clipboard.writeText(issued.token); setCopied(true); }
            catch { field?.focus(); field?.select(); }
          }}>{t(copied ? "copied" : "copy")}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setIssued(null)}>{t("hide")}</Button>
        </div>
      )}
      {change.isError && <p role="alert" className="text-sm text-destructive">{t(change.error.message === "conflict" ? "conflict" : "unavailable")}</p>}
    </section>
  );
}
