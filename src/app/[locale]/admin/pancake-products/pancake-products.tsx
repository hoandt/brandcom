"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { usePancakeIntegrations } from "@/lib/use-pancake-integrations";
import { useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Link2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { AuriaMappingVariant, PancakeCatalogVariant } from "@/lib/pancake-catalog";
import { cn } from "@/lib/utils";
import { BulkSkuMatch } from "./bulk-sku-match";

const endpoint = "/api/admin/pancake/products";
const queryKey = ["admin", "pancake-products"] as const;
const buttonStyle = "gap-1.5 rounded-md px-3 tracking-normal";

type Catalog<T> = { configured?: boolean; variants: T[]; hasNext: boolean };

function useCatalog<T>(source: "auria" | "pancake", shopId: number, initialSearch = "") {
  const [filters, setFilters] = useState({ search: initialSearch, page: 1 });
  const query = useQuery<Catalog<T>>({
    queryKey: [...queryKey, source, shopId, filters.search, filters.page],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ source, shopId: String(shopId), search: filters.search, page: String(filters.page) });
      const response = await fetch(`${endpoint}?${params}`, { signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load products.");
      return result;
    },
    staleTime: source === "auria" ? 60_000 : 2 * 60_000,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });
  return {
    query, page: filters.page,
    changePage: (page: number) => setFilters(current => ({ ...current, page })),
    search: (term: string) => setFilters({ search: term.trim(), page: 1 }),
  };
}

function CatalogPanel<T extends { id: string }>({ title, catalog, searchTerm, onSearchTerm, renderRow }: {
  title: string;
  catalog: ReturnType<typeof useCatalog<T>>;
  searchTerm: string;
  onSearchTerm: (value: string) => void;
  renderRow: (item: T, updating: boolean) => ReactNode;
}) {
  const { query, page, changePage, search } = catalog;
  const hasRows = Boolean(query.data?.variants.length);
  return (
    <section aria-label={title} className="min-w-0 rounded-md border bg-card">
      <div className="space-y-3 border-b p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          <Button type="button" size="xs" variant="outline" className={buttonStyle}
            onClick={() => void query.refetch()} disabled={query.isFetching} aria-label={`Refresh ${title}`}>
            <RefreshCw className="size-3.5" aria-hidden /> Refresh
          </Button>
        </div>
        <form className="flex gap-2" onSubmit={event => { event.preventDefault(); search(searchTerm); }}>
          <input className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
            aria-label={`Search ${title}`} placeholder="Product name or SKU" maxLength={120}
            value={searchTerm} onChange={event => onSearchTerm(event.target.value)} />
          <Button type="submit" size="xs" variant="outline" className={buttonStyle}>Search</Button>
        </form>
      </div>
      {query.isPending && <div className="space-y-2 p-3" aria-label={`Loading ${title}`}>
        {Array.from({ length: 5 }, (_, index) => <Skeleton className="h-12 w-full" key={index} />)}
      </div>}
      {query.isError && <p role="alert" className="p-3 text-sm text-destructive">{query.error.message}</p>}
      {query.data?.configured === false && <p className="p-3 text-sm text-muted-foreground">Configure the Pancake shop to browse its catalog.</p>}
      {query.data && query.data.configured !== false && !hasRows && <p className="p-3 text-sm text-muted-foreground">No variants found.</p>}
      {hasRows && <ul className="max-h-[32rem] divide-y overflow-y-auto" aria-busy={query.isPlaceholderData}>
        {query.data?.variants.map(item => <li key={item.id}>{renderRow(item, query.isPlaceholderData)}</li>)}
      </ul>}
      {(page > 1 || query.data?.hasNext) && (
        <div className="flex items-center justify-between border-t p-3">
          <Button type="button" size="xs" variant="outline" className={buttonStyle}
            disabled={page === 1 || query.isPlaceholderData} onClick={() => changePage(page - 1)}>
            <ChevronLeft className="size-3.5" aria-hidden /> Previous
          </Button>
          <span className="text-xs text-muted-foreground">Page {page}</span>
          <Button type="button" size="xs" variant="outline" className={buttonStyle}
            disabled={!query.data?.hasNext || query.isPlaceholderData} onClick={() => changePage(page + 1)}>
            Next <ChevronRight className="size-3.5" aria-hidden />
          </Button>
        </div>
      )}
    </section>
  );
}

function VariantLabel({ productName, name, sku }: { productName: string; name?: string | null; sku?: string | null }) {
  return <span className="block min-w-0">
    <span className="block break-words text-sm font-medium">{productName}</span>
    {(name || sku) && <span className="block break-words text-xs text-muted-foreground">
      {[name, sku].filter(Boolean).join(" · ")}
    </span>}
  </span>;
}

function ProductMapping({ shopId, initialSku, orderId }: { shopId: number; initialSku: string; orderId?: string }) {
  const client = useQueryClient();
  const auria = useCatalog<AuriaMappingVariant>("auria", shopId, initialSku);
  const pancake = useCatalog<PancakeCatalogVariant>("pancake", shopId);
  const [auriaSearch, setAuriaSearch] = useState(initialSku);
  const [preselectSku, setPreselectSku] = useState(initialSku);
  const [pancakeSearch, setPancakeSearch] = useState("");
  const [chosenAuria, setChosenAuria] = useState<AuriaMappingVariant>();
  const [chosenPancake, setChosenPancake] = useState<PancakeCatalogVariant>();
  const [notice, setNotice] = useState("");
  const selectedAuria = chosenAuria
    ? auria.query.data?.variants.find(variant => variant.id === chosenAuria.id) ?? chosenAuria
    : auria.query.data?.variants.find(variant => preselectSku && variant.sku === preselectSku);
  const configured = pancake.query.data?.configured === true;

  const save = useMutation({
    mutationFn: async ({ auriaVariantId, pancakeVariationId }: { auriaVariantId: string; pancakeVariationId: string | null }) => {
      const result = await fetch(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shopId, auriaVariantId, pancakeVariationId }),
      });
      if (!result.ok) {
        const body = await result.json().catch(() => ({}));
        throw new Error(body.error || "Could not save the mapping.");
      }
    },
    onSuccess: async (_result, { pancakeVariationId }) => {
      setNotice(pancakeVariationId ? "Product mapping saved." : "Product mapping removed.");
      setChosenAuria(undefined);
      setPreselectSku("");
      setChosenPancake(undefined);
      await client.invalidateQueries({ queryKey: [...queryKey, "auria"] });
      if (orderId) await client.invalidateQueries({ queryKey: ["admin", "order", orderId, "pancake"] });
    },
  });

  return (
    <div className="space-y-4">
      <BulkSkuMatch shopId={shopId} disabled={save.isPending} />
      <div className="space-y-3 rounded-md border bg-card p-3" aria-label="Product mapping">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid flex-1 gap-2 text-sm sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Auria variant</p>
              {selectedAuria ? <VariantLabel productName={selectedAuria.productName} name={selectedAuria.name} sku={selectedAuria.sku} /> : "Select an Auria variant"}
              {selectedAuria?.mapping && <p className="mt-1 text-xs text-muted-foreground">
                Linked to {[selectedAuria.mapping.productName, selectedAuria.mapping.variantName, selectedAuria.mapping.sku].filter(Boolean).join(" · ")}
              </p>}
            </div>
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Pancake variant</p>
              {chosenPancake ? <VariantLabel productName={chosenPancake.productName} name={chosenPancake.variantName} sku={chosenPancake.sku} /> : "Select a Pancake variant"}
            </div>
          </div>
          {selectedAuria && <Button type="button" size="xs" variant="outline" className={buttonStyle}
            disabled={save.isPending || !configured} onClick={() => { setPancakeSearch(selectedAuria.sku); pancake.search(selectedAuria.sku); }}>
            Find matching SKU
          </Button>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" className={buttonStyle}
              disabled={!selectedAuria || !chosenPancake || selectedAuria.mapping?.id === chosenPancake.id || save.isPending || !configured}
              onClick={() => {
                if (!selectedAuria || !chosenPancake) return;
                setNotice(""); save.mutate({ auriaVariantId: selectedAuria.id, pancakeVariationId: chosenPancake.id });
              }}>
              <Link2 className="size-4" aria-hidden /> {save.isPending ? "Saving…" : selectedAuria?.mapping ? "Update mapping" : "Save mapping"}
            </Button>
            {selectedAuria?.mapping && <Button type="button" size="xs" variant="ghost" className={buttonStyle}
              disabled={save.isPending || !configured}
              onClick={() => { setNotice(""); save.mutate({ auriaVariantId: selectedAuria.id, pancakeVariationId: null }); }}>
              Remove mapping
            </Button>}
          </div>
          {notice && <p className="text-sm text-green-800" role="status">{notice}</p>}
          {save.error && <p className="text-sm text-destructive" role="alert">{save.error.message}</p>}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <CatalogPanel<AuriaMappingVariant> title="Auria catalog" catalog={auria} searchTerm={auriaSearch} onSearchTerm={setAuriaSearch}
          renderRow={(variant, updating) => (
            <button type="button" aria-pressed={selectedAuria?.id === variant.id} disabled={updating || save.isPending}
              className={cn("flex w-full items-start justify-between gap-2 px-3 py-2 text-left hover:bg-muted focus-visible:outline-primary", selectedAuria?.id === variant.id && "bg-accent")}
              onClick={() => { setNotice(""); setPreselectSku(""); setChosenAuria(variant); setChosenPancake(undefined); save.reset(); }}>
              <VariantLabel productName={variant.productName} name={variant.name} sku={variant.sku} />
              {variant.mapping && <span className="rounded bg-green-100 px-2 py-0.5 text-xs text-green-800">Mapped</span>}
            </button>
          )} />
        <CatalogPanel<PancakeCatalogVariant> title="Pancake catalog" catalog={pancake} searchTerm={pancakeSearch} onSearchTerm={setPancakeSearch}
          renderRow={(variant, updating) => (
            <button type="button" aria-pressed={chosenPancake?.id === variant.id} disabled={updating || variant.locked || save.isPending}
              className={cn("flex w-full items-start justify-between gap-2 px-3 py-2 text-left hover:bg-muted focus-visible:outline-primary disabled:opacity-60", chosenPancake?.id === variant.id && "bg-accent")}
              onClick={() => { setNotice(""); setChosenPancake(variant); save.reset(); }}>
              <VariantLabel productName={variant.productName} name={variant.variantName} sku={variant.sku} />
              {variant.locked && <span className="text-xs text-muted-foreground">Locked</span>}
            </button>
          )} />
      </div>
    </div>
  );
}


export function PancakeProducts({ locale }: { locale: string }) {
  const settings = usePancakeIntegrations();
  const params = useSearchParams();
  const requestedShop = Number(params.get("shopId"));
  const initialSku = params.get("sku")?.trim().slice(0, 120) ?? "";
  const requestedOrder = params.get("orderId") ?? "";
  const orderId = /^[a-zA-Z0-9_-]{1,128}$/.test(requestedOrder) ? requestedOrder : undefined;
  const [chosenShop, setChosenShop] = useState<number>();
  const readyShops = settings.data?.shops.filter(shop => shop.ready) ?? [];
  const shopId = [chosenShop, requestedShop, settings.data?.defaultShopId, readyShops[0]?.shopId]
    .find(id => readyShops.some(shop => shop.shopId === id));
  return (
    <div className="space-y-4">
      <header className="space-y-2">
        {orderId
          ? <Link className="text-sm text-primary hover:underline" href={`/${locale}/admin/orders/${orderId}`}>Back to order</Link>
          : <Link className="text-sm text-primary hover:underline" href={`/${locale}/admin/integrations`}>Integrations</Link>}
        <h1>Pancake Products</h1>
        <p className="text-sm text-muted-foreground">Link each Auria variant to the Pancake variant that should appear on new orders.</p>
        {shopId && <div className="flex items-center gap-2 text-sm font-medium">
          <label htmlFor="pancake-catalog-shop">Pancake shop</label>
          <select id="pancake-catalog-shop" value={shopId}
            className="h-9 rounded-md border bg-background px-2"
            onChange={event => setChosenShop(Number(event.target.value))}>
            {readyShops.map(shop => <option key={shop.shopId} value={shop.shopId}>
              Shop {shop.shopId}{shop.shopId === settings.data?.defaultShopId ? " (default)" : ""}
            </option>)}
          </select>
        </div>}
      </header>
      {settings.isPending && <Skeleton className="h-24 w-full" aria-label="Loading Pancake shops" />}
      {settings.isError && <p role="alert" className="text-sm text-destructive">
        Could not load Pancake shops. <button type="button" className="underline" onClick={() => void settings.refetch()}>Retry</button>
      </p>}
      {settings.data && !shopId && <p className="rounded-md border bg-card p-4 text-sm">Connect a Pancake shop to start mapping products.</p>}
      {shopId && <ProductMapping key={`${shopId}:${initialSku}`} shopId={shopId} initialSku={initialSku} orderId={orderId} />}
    </div>
  );
}
