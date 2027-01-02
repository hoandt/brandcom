"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SwiftHubToken } from "./swifthub-token";
import type { OrderWebhookSettings, OrderWebhookTestResult } from "@/lib/order-webhook-settings";

const endpoint = "/api/admin/webhooks";
const queryKey = ["admin", "order-webhook"] as const;
const knownErrors = ["invalidInput", "invalidUrl", "missingSecret", "conflict", "testNotConfigured"] as const;

async function requestSettings<T>(options?: RequestInit): Promise<T> {
  const response = await fetch(endpoint, options);
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error);
  }
  return response.json();
}

function WebhookForm({ settings, onSaved, onReload }: {
  settings: OrderWebhookSettings;
  onSaved: (value: OrderWebhookSettings) => void;
  onReload: () => void;
}) {
  const t = useTranslations("AdminWebhooks");
  const [url, setUrl] = useState(settings.url);
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(settings.enabled);
  const dirty = url.trim() !== settings.url || Boolean(secret.trim()) || enabled !== settings.enabled;
  const testReady = Boolean(settings.url && settings.hasSecret) && !dirty;

  const test = useMutation({
    mutationFn: () => requestSettings<OrderWebhookTestResult>({ method: "POST" }),
  });
  const save = useMutation({
    mutationFn: () => requestSettings<OrderWebhookSettings>({
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, secret, enabled }),
    }),
    onMutate: () => { test.reset(); },
    onSuccess: (value) => {
      setUrl(value.url);
      setSecret("");
      setEnabled(value.enabled);
      onSaved(value);
    },
  });
  const errorKey = knownErrors.find((key) => key === (save.error ?? test.error)?.message);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <>
      <form onSubmit={submit} className="space-y-4 rounded-lg border bg-card p-4 sm:p-5">
        <fieldset disabled={save.isPending || test.isPending} className="space-y-4">
          <label className="grid gap-1.5 text-sm font-medium">
            {t("url")}
            <Input type="url" value={url} onChange={(event) => setUrl(event.target.value)} maxLength={2048}
              placeholder="https://example.com/webhooks/auria" required={enabled} />
          </label>
          {settings.source === "environment" && <p className="text-xs text-muted-foreground">{t("environment")}</p>}
          <label className="grid gap-1.5 text-sm font-medium">
            {t("secret")}
            <Input type="password" value={secret} onChange={(event) => setSecret(event.target.value)}
              autoComplete="new-password" maxLength={512} required={enabled && !settings.hasSecret} aria-describedby="order-webhook-secret-help" />
            <span id="order-webhook-secret-help" className="text-xs font-normal text-muted-foreground">{t(settings.hasSecret ? "keepSecret" : "secretHelp")}</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input className="mt-1 accent-primary" type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            <span>
              <span className="block font-medium">{t("enable")}</span>
              <span className="block text-xs text-muted-foreground">{t("enableHelp")}</span>
            </span>
          </label>
        </fieldset>
        {save.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t(`errors.${errorKey ?? "saveFailed"}`)}
            {errorKey === "conflict" && <button type="button" className="ml-2 underline" onClick={onReload}>{t("reload")}</button>}
          </p>
        )}
        <Button type="submit" disabled={save.isPending || test.isPending || (!dirty && settings.source !== "environment")}>
          {t(save.isPending ? "saving" : "save")}
        </Button>
      </form>
      <section className="space-y-3 rounded-lg border bg-card p-4 sm:p-5" aria-labelledby="webhook-test-heading">
        <h2 id="webhook-test-heading" className="m-0 font-sans text-base font-semibold">{t("testTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("testHelp")}</p>
        <Button type="button" variant="outline" disabled={!testReady || test.isPending || save.isPending} onClick={() => test.mutate()}>
          {t(test.isPending ? "testing" : "test")}
        </Button>
        {!testReady && <p className="text-xs text-muted-foreground">{t("testNeedsSave")}</p>}
        {test.isError && <p role="alert" className="text-sm text-destructive">{t(`errors.${errorKey ?? "testFailed"}`)}</p>}
        {test.data && !dirty && (
          <div role="status" className="space-y-1 rounded-md border p-3 text-sm">
            <p className={test.data.outcome === "delivered" ? "font-medium text-primary" : "font-medium text-destructive"}>
              {t(`outcomes.${test.data.outcome}`)}
            </p>
            <p className="text-xs text-muted-foreground">
              {test.data.status !== null && `HTTP ${test.data.status} · `}{test.data.durationMs.toLocaleString()} ms
            </p>
            <code className="block break-all text-xs text-muted-foreground">{test.data.id}</code>
          </div>
        )}
      </section>
    </>
  );
}

export default function WebhooksPage() {
  const t = useTranslations("AdminWebhooks");
  const client = useQueryClient();
  const [saved, setSaved] = useState(false);
  const settings = useQuery({
    queryKey,
    queryFn: ({ signal }) => requestSettings<OrderWebhookSettings>({ signal }),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  return (
    <section className="mx-auto max-w-2xl space-y-4">
      <header>
        <h1 className="mb-1 font-sans text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </header>
      <SwiftHubToken />
      {saved && <p role="status" className="text-sm font-medium text-primary">{t("saved")}</p>}
      {settings.data ? (
        <WebhookForm key={JSON.stringify(settings.data)} settings={settings.data}
          onSaved={(value) => {
            client.setQueryData(queryKey, value);
            void client.invalidateQueries({ queryKey });
            setSaved(true);
          }}
          onReload={() => void settings.refetch()} />
      ) : settings.isError ? (
        <div role="alert" className="flex items-center gap-3 rounded-lg border p-4 text-sm text-destructive">
          {t("errors.loadFailed")}
          <Button type="button" variant="outline" size="sm" onClick={() => void settings.refetch()}>{t("reload")}</Button>
        </div>
      ) : (
        <div role="status" className="space-y-4 rounded-lg border p-4" aria-label={t("loading")}>
          <Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-8 w-28" />
        </div>
      )}
    </section>
  );
}
