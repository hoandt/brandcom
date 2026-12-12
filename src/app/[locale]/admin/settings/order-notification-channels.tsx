"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { OrderNotificationChannelInput, OrderNotificationChannelStatus } from "@/lib/order-notification-channels";

const queryKey = ["admin", "order-notification-channels"] as const;
const endpoint = "/api/admin/settings/order-notifications";
const channels = [
  {
    provider: "pumble",
    name: "Pumble",
    credentialLabel: "Incoming webhook URL",
    hint: "Use an incoming webhook from your Pumble channel.",
  },
  {
    provider: "telegram",
    name: "Telegram",
    credentialLabel: "Bot token",
    hint: "Give the bot permission to post in your Telegram chat or channel.",
  },
] as const;

export function OrderNotificationChannels() {
  const query = useQuery<OrderNotificationChannelStatus>({
    queryKey,
    queryFn: async ({ signal }) => {
      const response = await fetch(endpoint, { signal, cache: "no-store" });
      if (!response.ok) throw new Error("Could not load notification channels.");
      return response.json();
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  return (
    <div className="grid gap-3 border-t pt-4 md:col-span-2">
      <div>
        <h3 className="text-sm font-bold">Chat notifications</h3>
        <p className="text-xs text-muted-foreground">Send new-order alerts to your team’s chat.</p>
      </div>
      {query.isPending ? (
        <div className="grid gap-3 md:grid-cols-2" role="status" aria-label="Loading notification channels">
          {channels.map(({ provider }) => <div key={provider} className="h-36 animate-pulse border bg-muted/50" />)}
        </div>
      ) : query.isError ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span role="alert" className="text-destructive">{query.error.message}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>Retry</Button>
        </div>
      ) : (
        <div className="grid items-start gap-3 md:grid-cols-2">
          {channels.map((channel) => (
            <ChannelCard key={channel.provider} channel={channel} status={query.data[channel.provider]} />
          ))}
        </div>
      )}
    </div>
  );
}

function ChannelCard({ channel, status }: {
  channel: (typeof channels)[number];
  status: OrderNotificationChannelStatus[keyof OrderNotificationChannelStatus];
}) {
  const { provider, name, credentialLabel, hint } = channel;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [credential, setCredential] = useState("");
  const [chatId, setChatId] = useState("");
  const save = useMutation({
    mutationFn: async (input: OrderNotificationChannelInput) => {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error || "Could not update the notification channel.");
      }
    },
    onSuccess: async (_, input) => {
      await queryClient.invalidateQueries({ queryKey });
      setCredential("");
      setChatId("");
      setEditing(false);
      toast.success(input.config ? `${name} settings saved` : `${name} removed`);
      save.reset();
    },
    gcTime: 0,
  });

  const showFields = editing || status !== "configured";
  const canSave = Boolean(credential.trim() && (provider === "pumble" || chatId.trim()));

  function saveChannel() {
    if (canSave && !save.isPending) {
      save.mutate(provider === "pumble"
        ? { provider, config: { webhookUrl: credential } }
        : { provider, config: { botToken: credential, chatId } });
    }
  }

  return (
    <div className="grid min-w-0 gap-3 border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{name}</h4>
        <span className="text-xs font-medium text-muted-foreground">
          {status === "configured" ? "Configured" : status === "needsReconnection" ? "Re-enter credentials" : "Not configured"}
        </span>
      </div>
      {showFields && (
        <fieldset className="grid min-w-0 gap-2" disabled={save.isPending} onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            saveChannel();
          }
        }}>
          <p className="text-xs text-muted-foreground">{hint}</p>
          <label className="grid gap-1 text-xs font-medium">
            {credentialLabel}
            <Input type="password" value={credential} onChange={(event) => setCredential(event.target.value)} maxLength={1024} autoComplete="off" />
          </label>
          {provider === "telegram" && (
            <label className="grid gap-1 text-xs font-medium">
              Chat ID or @channelname
              <Input value={chatId} onChange={(event) => setChatId(event.target.value)} maxLength={65} autoComplete="off" autoCapitalize="off" spellCheck={false} />
            </label>
          )}
        </fieldset>
      )}
      {save.isError && <p role="alert" className="text-xs text-destructive">{save.error.message}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {showFields ? (
          <Button type="button" variant="outline" size="sm" disabled={save.isPending || !canSave} onClick={saveChannel}>
            {save.isPending && save.variables.config ? "Saving…" : `Save ${name}`}
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => { save.reset(); setEditing(true); }}>Replace credentials</Button>
        )}
        {editing && (
          <Button type="button" variant="ghost" size="sm" disabled={save.isPending} onClick={() => {
            setCredential("");
            setChatId("");
            setEditing(false);
            save.reset();
          }}>Cancel</Button>
        )}
        {status !== "disconnected" && (
          <Button type="button" variant="ghost" size="sm" disabled={save.isPending} onClick={() => save.mutate({ provider, config: null })}>
            {save.isPending && !save.variables.config ? "Removing…" : `Remove ${name}`}
          </Button>
        )}
      </div>
    </div>
  );
}
