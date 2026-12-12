"use client";

import Link from "next/link";
import { Link2, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { PancakeIntegrations } from "@/lib/pancake-settings";
import { pancakeIntegrationsQueryKey, requestPancakeIntegrations, usePancakeIntegrations } from "@/lib/use-pancake-integrations";
import { cn } from "@/lib/utils";
import { WarehouseMappingDialog } from "./warehouse-mapping-dialog";

const actionButton = "gap-1.5 rounded-md px-3 tracking-normal";

function send(payload: object) {
  return requestPancakeIntegrations({
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
}

function ConnectForm({ editing, onConnected, onBusy, onCancel }: {
  editing?: number;
  onConnected: (settings: PancakeIntegrations) => Promise<void>;
  onBusy: (busy: boolean) => void;
  onCancel: () => void;
}) {
  const [shopId, setShopId] = useState(editing ? String(editing) : "");
  const [token, setToken] = useState("");
  const connect = useMutation({
    mutationFn: () => send({ action: "connect", shopId: Number(shopId), token }),
    onMutate: () => { onBusy(true); },
    onSuccess: async (settings) => {
      setToken("");
      await onConnected(settings);
    },
    onSettled: () => onBusy(false),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    connect.mutate();
  }
  const pending = connect.isPending;

  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset className="space-y-3" disabled={pending}>
        <label className="grid gap-1.5 text-sm font-medium">
          Platform
          <select className="h-9 rounded-md border bg-background px-2" defaultValue="pancake">
            <option value="pancake">Pancake POS</option>
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Shop ID
          <Input inputMode="numeric" pattern="[0-9]{1,10}" value={shopId} readOnly={editing !== undefined}
            required onChange={event => setShopId(event.target.value)} />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          API token
          <Input type="password" autoComplete="new-password" value={token} maxLength={1024}
            required onChange={event => setToken(event.target.value)} />
        </label>
      </fieldset>
      {connect.error && <p role="alert" className="text-sm text-destructive">{connect.error.message}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="outline" className={actionButton} disabled={pending} onClick={onCancel}>Cancel</Button>
        <Button type="submit" size="sm" className={actionButton} disabled={pending}>
          {pending ? "Checking…" : editing ? "Save token" : "Connect shop"}
        </Button>
      </div>
    </form>
  );
}

export function IntegrationsClient({ locale, initialWarehouseShop, initialWarehouseFocus, returnHref }: {
  locale: string;
  initialWarehouseShop?: number;
  initialWarehouseFocus?: string;
  returnHref?: string;
}) {
  const queryClient = useQueryClient();
  const query = usePancakeIntegrations();
  const [dialog, setDialog] = useState<number | "new" | null>(null);
  const [warehouseShop, setWarehouseShop] = useState(initialWarehouseShop);
  const [warehouseFocus, setWarehouseFocus] = useState(initialWarehouseFocus);
  const [notice, setNotice] = useState("");
  const [connecting, setConnecting] = useState(false);

  async function refresh(settings: PancakeIntegrations) {
    queryClient.setQueryData(pancakeIntegrationsQueryKey, settings);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: pancakeIntegrationsQueryKey }),
      queryClient.invalidateQueries({ queryKey: ["admin", "pancake-products"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "order"] }),
    ]);
  }

  const manage = useMutation({
    mutationFn: ({ action, shopId }: { action: "test" | "setDefault"; shopId: number }) => send({ action, shopId }),
    onSuccess: async (settings, { action }) => {
      setNotice(action === "test" ? "Pancake catalog access verified." : "Default shop updated.");
      await refresh(settings);
    },
  });

  function openDialog(value: number | "new") {
    manage.reset();
    setNotice("");
    setDialog(value);
  }

  const busy = connecting || manage.isPending;
  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {returnHref && <Link className="text-sm text-primary hover:underline" href={returnHref}>Back to order</Link>}
          <h1>Integrations</h1>
          <p className="text-sm text-muted-foreground">Connect Pancake POS to sync orders and map product variants.</p>
        </div>
        <Button type="button" size="sm" className={actionButton} disabled={busy || query.isPending || query.isError}
          onClick={() => openDialog("new")}><Plus className="size-4" aria-hidden /> Add platform</Button>
      </header>
      {notice && <p className="text-sm text-green-800" role="status">{notice}</p>}
      {manage.error && <p role="alert" className="text-sm text-destructive">{manage.error.message}</p>}
      {query.isPending && <Skeleton className="h-24 w-full" aria-label="Loading integrations" />}
      {query.isError && <div className="rounded-md border bg-card p-4 text-sm" role="alert">
        Could not load integrations. <button className="underline" type="button" onClick={() => void query.refetch()}>Retry</button>
      </div>}
      {query.data?.shops.length === 0 && <p className="rounded-md border bg-card p-4 text-sm text-muted-foreground">No shops connected.</p>}
      {query.data?.shops.map(shop => (
        <section key={shop.shopId} id={`pancake-shop-${shop.shopId}`} className="scroll-mt-4 space-y-3 rounded-md border bg-card p-4" aria-label={`Pancake shop ${shop.shopId}`}>
          <div className="flex flex-wrap items-center gap-2">
            <Link2 className="size-4" aria-hidden />
            <h2 className="text-sm font-semibold">Pancake POS</h2>
            {query.data.defaultShopId === shop.shopId && <span className="rounded-sm bg-primary/10 px-2 py-0.5 text-xs text-primary">Default for new orders</span>}
            {!shop.ready && <span className="rounded-sm bg-amber-100 px-2 py-0.5 text-xs text-amber-900">Reconnect</span>}
          </div>
          <p className="text-sm text-muted-foreground">Shop ID {shop.shopId}{shop.source === "environment" && " · Configured on server"}</p>
          <div className="flex flex-wrap gap-2">
            {shop.ready && <Link className={cn(buttonVariants({ variant: "outline", size: "xs" }), actionButton)}
              href={`/${locale}/admin/pancake-products?shopId=${shop.shopId}`}>Map products</Link>}
            {shop.ready && <Button type="button" variant="outline" size="xs" className={actionButton} disabled={busy}
              onClick={() => { setNotice(""); setWarehouseFocus(undefined); setWarehouseShop(shop.shopId); }}>Map warehouses</Button>}
            <Button type="button" variant="outline" size="xs" className={actionButton} disabled={!shop.ready || busy}
              onClick={() => { setNotice(""); manage.mutate({ action: "test", shopId: shop.shopId }); }}>Test connection</Button>
            <Button type="button" variant="outline" size="xs" className={actionButton} disabled={busy}
              onClick={() => openDialog(shop.shopId)}>Replace token</Button>
            {query.data.defaultShopId !== shop.shopId && <Button type="button" variant="outline" size="xs" className={actionButton}
              disabled={!shop.ready || busy} onClick={() => { setNotice(""); manage.mutate({ action: "setDefault", shopId: shop.shopId }); }}>
              Make default
            </Button>}
          </div>
        </section>
      ))}
      <Dialog open={dialog !== null} onOpenChange={open => { if (!open && !connecting) setDialog(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{typeof dialog === "number" ? "Replace Pancake API token" : "Add platform"}</DialogTitle>
            <DialogDescription>Auria checks catalog access before saving the connection.</DialogDescription>
          </DialogHeader>
          {dialog !== null && <ConnectForm key={dialog} editing={typeof dialog === "number" ? dialog : undefined}
            onBusy={setConnecting}
            onCancel={() => setDialog(null)} onConnected={async settings => {
              setDialog(null);
              setNotice("Pancake shop connected.");
              await refresh(settings);
            }} />}
        </DialogContent>
      </Dialog>
      {warehouseShop && query.data?.shops.some(shop => shop.ready && shop.shopId === warehouseShop) && (
        <WarehouseMappingDialog key={warehouseShop} shopId={warehouseShop} locale={locale} focus={warehouseFocus} returnHref={returnHref}
          onClose={() => setWarehouseShop(undefined)}
          onSaved={() => {
            setWarehouseShop(undefined);
            setNotice("Warehouse mappings saved.");
            void queryClient.invalidateQueries({ queryKey: ["admin", "order"] });
          }} />
      )}
    </section>
  );
}
