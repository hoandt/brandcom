"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type Ref } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { PancakeWarehouseRouting, PancakeWarehouseSettings } from "@/lib/pancake-settings";
import { cn } from "@/lib/utils";

const endpoint = "/api/admin/integrations/pancake/warehouses";
const selectClass = "h-9 min-w-0 w-full rounded-md border bg-background px-2 text-sm";
const buttonClass = "rounded-md px-3 tracking-normal";

async function requestWarehouseSettings(url: string, options?: RequestInit): Promise<PancakeWarehouseSettings> {
  const response = await fetch(url, options);
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new Error(value?.error ?? "Could not load warehouse settings.");
  return value;
}

function WarehouseSelect({ value, onChange, options, unset, selectRef }: {
  value: string;
  onChange: (value: string) => void;
  options: PancakeWarehouseSettings["pancake"];
  unset: string;
  selectRef?: Ref<HTMLSelectElement>;
}) {
  const missing = value && !options.some(item => item.id === value);
  return (
    <select ref={selectRef} value={value} onChange={event => onChange(event.target.value)} className={selectClass}>
      <option value="">{unset}</option>
      {missing && <option value={value} disabled>Saved warehouse unavailable</option>}
      {options.map(item => <option key={item.id} value={item.id} disabled={!item.canCreateOrders}>
        {item.name}{item.canCreateOrders ? "" : " (order creation disabled)"}
      </option>)}
    </select>
  );
}

function WarehouseMappingForm({ settings, onSave, pending, error, locale, focus }: {
  settings: PancakeWarehouseSettings;
  onSave: (value: PancakeWarehouseRouting) => void;
  pending: boolean;
  error?: string;
  locale: string;
  focus?: string;
}) {
  const [links, setLinks] = useState(() => Object.fromEntries(settings.routing.links.map(link => [link.auriaWarehouseId, link.pancakeWarehouseId])));
  const [fallback, setFallback] = useState(settings.routing.fallbackWarehouseId ?? "");
  const field = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.scrollIntoView({ block: "nearest" });
  }, [focus]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave({
      links: settings.auria.flatMap(({ id }) => links[id] ? [{ auriaWarehouseId: id, pancakeWarehouseId: links[id] }] : []),
      fallbackWarehouseId: fallback || null,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={pending} className="space-y-4">
        {settings.auria.length === 0 && <p className="text-sm">
          Add a warehouse in <Link href={`/${locale}/admin/warehouses`} className="text-primary underline">Auria Warehouses</Link> to create a mapping.
        </p>}
        {settings.pancake.length === 0 && <p className="text-sm text-muted-foreground">This Pancake shop has no warehouses.</p>}
        <div className="divide-y rounded-md border">
          {settings.auria.map(warehouse => (
            <label key={warehouse.id} className={cn("grid gap-2 px-3 py-2.5 sm:grid-cols-2 sm:items-center",
              focus === warehouse.id && "bg-primary/5")}>
              <span className="text-sm font-medium">
                {warehouse.name}
                <span className="block text-xs font-normal text-muted-foreground">
                  {warehouse.code}{warehouse.isDefault && " · Default in Auria"}{!warehouse.isActive && " · Inactive"}
                </span>
              </span>
              <WarehouseSelect value={links[warehouse.id] ?? ""} options={settings.pancake} unset="Choose a Pancake warehouse"
                selectRef={focus === warehouse.id ? field : undefined}
                onChange={value => setLinks(current => ({ ...current, [warehouse.id]: value }))} />
            </label>
          ))}
        </div>
        <label className="grid gap-1.5 text-sm font-medium">
          Fallback for items without a warehouse allocation
          <WarehouseSelect value={fallback} options={settings.pancake} onChange={setFallback} unset="No fallback"
            selectRef={focus === "fallback" ? field : undefined} />
        </label>
      </fieldset>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end border-t pt-3">
        <Button type="submit" size="sm" className={buttonClass} disabled={pending}>{pending ? "Saving…" : "Save warehouse mappings"}</Button>
      </div>
    </form>
  );
}

export function WarehouseMappingDialog({ shopId, locale, focus, returnHref, onClose, onSaved }: {
  shopId: number;
  locale: string;
  focus?: string;
  returnHref?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const queryKey = ["admin", "pancake", "warehouses", shopId] as const;
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => requestWarehouseSettings(`${endpoint}?shopId=${shopId}`, { signal }),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const save = useMutation({
    mutationFn: (routing: PancakeWarehouseRouting) => requestWarehouseSettings(endpoint, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shopId, routing }),
    }),
    onSuccess: async settings => {
      queryClient.setQueryData(queryKey, settings);
      await queryClient.invalidateQueries({ queryKey });
      onSaved();
    },
  });

  return (
    <Dialog open onOpenChange={open => { if (!open && !save.isPending) onClose(); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Map warehouses · Pancake shop {shopId}</DialogTitle>
          <DialogDescription>Link each Auria warehouse to its Pancake counterpart. Once configured, orders with an unmapped allocation or allocations that point to different Pancake warehouses need review.</DialogDescription>
        </DialogHeader>
        {query.isPending && <Skeleton className="h-24 w-full" aria-label="Loading warehouses" />}
        {query.isError && <p role="alert" className="text-sm text-destructive">
          {query.error.message}{" "}
          <button type="button" className="underline" onClick={() => void query.refetch()}>Retry</button>
        </p>}
        {query.data && (
          <WarehouseMappingForm settings={query.data} locale={locale} focus={focus} onSave={routing => save.mutate(routing)}
            pending={save.isPending} error={save.error?.message} />
        )}
        {returnHref && <Link className="text-sm text-primary hover:underline" href={returnHref}>Back to order</Link>}
      </DialogContent>
    </Dialog>
  );
}
