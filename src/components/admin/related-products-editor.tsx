"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Link2, Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RELATED_PRODUCTS_LIMIT } from "@/lib/related-products";

type CatalogProduct = {
  id: string;
  name: string;
  slug: string;
  status: string;
  variants: { sku: string }[];
};

type RelatedProducts = { productIds: string[] };

function searchText(value: string) {
  return value.toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d").trim();
}

export function RelatedProductsEditor({ productId }: { productId: string }) {
  const t = useTranslations("AdminRelatedProducts");
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<string[]>();
  const queryKey = ["admin-related-products", productId];
  const url = `/api/admin/products/${encodeURIComponent(productId)}/related-products`;
  const settings = useQuery<RelatedProducts>({
    queryKey,
    queryFn: async ({ signal }) => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(t("loadError"));
      return response.json();
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const catalog = useQuery<{ products: CatalogProduct[] }>({
    queryKey: ["admin-products-list"],
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/admin/products/list", { signal });
      if (!response.ok) throw new Error(t("loadError"));
      return response.json();
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const save = useMutation({
    mutationFn: async (productIds: string[]): Promise<RelatedProducts> => {
      const response = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds }),
      });
      if (!response.ok) throw new Error(t(response.status === 400 ? "invalidSelection" : "saveError"));
      return response.json();
    },
    onSuccess: async (data) => {
      client.setQueryData(queryKey, data);
      setDraft(undefined);
      await client.invalidateQueries({ queryKey });
    },
  });

  const saved = settings.data?.productIds ?? [];
  const selected = draft ?? saved;
  const products = catalog.data?.products ?? [];
  const byId = new Map(products.map(product => [product.id, product]));
  const term = searchText(search);
  const full = selected.length >= RELATED_PRODUCTS_LIMIT;
  const changed = selected.length !== saved.length || selected.some((id, index) => id !== saved[index]);
  const results = term && !full ? products.filter(product =>
    product.id !== productId && !selected.includes(product.id) &&
    [product.name, product.slug, ...product.variants.map(({ sku }) => sku)].some(value => searchText(value).includes(term)),
  ).slice(0, 8) : [];

  function replace(ids: string[]) {
    save.reset();
    setDraft(ids);
  }

  function move(index: number, offset: -1 | 1) {
    const reordered = [...selected];
    const destination = index + offset;
    [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
    replace(reordered);
  }

  return (
    <section className="space-y-3 border border-border bg-card p-3" aria-labelledby="admin-related-products-title">
      <div>
        <h2 id="admin-related-products-title" className="m-0 flex items-center gap-2 font-sans text-sm font-semibold">
          <Link2 className="size-4 text-primary" aria-hidden="true" />{t("title")}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">{t("description", { count: RELATED_PRODUCTS_LIMIT })}</p>
      </div>
      {settings.isPending || catalog.isPending ? (
        <div role="status" className="grid gap-2">
          <span className="sr-only">{t("loading")}</span>
          <div className="h-9 bg-muted motion-safe:animate-pulse" />
          <div className="h-9 w-2/3 bg-muted motion-safe:animate-pulse" />
        </div>
      ) : settings.isError || catalog.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {t("loadError")}
          <button type="button" className="font-semibold text-primary underline" onClick={() => {
            void settings.refetch();
            void catalog.refetch();
          }}>{t("retry")}</button>
        </div>
      ) : (
        <>
          {selected.length > 0 ? (
            <ol className="m-0 divide-y divide-border border border-border p-0">
              {selected.map((id, index) => {
                const product = byId.get(id);
                const name = product?.name ?? t("unavailable");
                return (
                  <li key={id} className="flex items-center justify-between gap-2 p-2">
                    <span className="min-w-0 text-sm font-medium">
                      <span>{name}</span>
                      {product && product.status !== "ACTIVE" && (
                        <span className="block text-xs font-normal text-muted-foreground">{t("unpublished")}</span>
                      )}
                    </span>
                    <div className="flex shrink-0">
                      <Button type="button" variant="ghost" size="icon-sm" className="rounded-sm"
                        aria-label={t("moveUp", { name })} disabled={index === 0 || save.isPending} onClick={() => move(index, -1)}>
                        <ArrowUp className="size-4" aria-hidden="true" />
                      </Button>
                      <Button type="button" variant="ghost" size="icon-sm" className="rounded-sm"
                        aria-label={t("moveDown", { name })} disabled={index === selected.length - 1 || save.isPending} onClick={() => move(index, 1)}>
                        <ArrowDown className="size-4" aria-hidden="true" />
                      </Button>
                      <Button type="button" variant="ghost" size="icon-sm" className="rounded-sm"
                        aria-label={t("remove", { name })} disabled={save.isPending} onClick={() => replace(selected.filter(item => item !== id))}>
                        <X className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : <p className="text-xs text-muted-foreground">{t("empty")}</p>}

          {!full && (
            <div className="space-y-1.5">
              <Input aria-label={t("search")} placeholder={t("search")} value={search} disabled={save.isPending}
                onChange={event => setSearch(event.target.value)}
                onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />
              {term && (results.length ? (
                <ul className="m-0 max-h-56 divide-y divide-border overflow-y-auto border border-border p-0">
                  {results.map(product => (
                    <li key={product.id}>
                      <button type="button" className="flex w-full items-center justify-between gap-2 p-2 text-left text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
                        aria-label={t("add", { name: product.name })} disabled={save.isPending}
                        onClick={() => replace([...selected, product.id])}>
                        <span className="min-w-0">
                          {product.name}
                          <span className="block truncate text-xs text-muted-foreground">{product.variants.map(({ sku }) => sku).join(" · ") || product.slug}</span>
                        </span>
                        <Plus className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-xs text-muted-foreground">{t("noResults")}</p>)}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="sm" className="rounded-sm" disabled={!changed || save.isPending}
              onClick={() => save.mutate(selected)}>
              {save.isPending ? t("saving") : t("save")}
            </Button>
            {save.isSuccess && <span role="status" className="text-xs text-primary">{t("saved")}</span>}
            {save.isError && <span role="alert" className="text-xs text-destructive">{save.error.message}</span>}
          </div>
        </>
      )}
    </section>
  );
}
