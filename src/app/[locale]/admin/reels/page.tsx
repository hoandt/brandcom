"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Film, Search, Upload, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { REEL_MAX_BYTES, REEL_MAX_DESCRIPTION_LENGTH, REEL_MAX_PRODUCTS, REEL_VIDEO_TYPES, reelDetailsSchema, type Reel, type ReelDetails, type ReelsLibrary, type ReelSource } from "@/lib/reels";

const sources: ReelSource[] = ["bundled", "homepage", "product", "uploaded"];
type Filter = "all" | "untagged" | ReelSource;
const badge = "rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground";
const field = "h-9 rounded-none px-2.5";
const errorCodes = ["tooLarge", "invalidFile", "invalidTags", "invalid", "missing", "unauthorized"] as const;

function searchText(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replaceAll("đ", "d").trim();
}

async function saveRequest(request: RequestInit) {
  const response = await fetch("/api/admin/reels", request);
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(response.status === 413 ? "tooLarge" : result?.code ?? "saveError");
  }
}

function ReelEditor({ reel, products, locale, onClose, onSaved }: {
  reel?: Reel;
  products: ReelsLibrary["products"];
  locale: string;
  onClose: () => void;
  onSaved: (created: boolean) => void;
}) {
  const t = useTranslations("AdminReels");
  const descriptionHintId = useId();
  const [title, setTitle] = useState(reel?.title ?? "");
  const [shortDescription, setShortDescription] = useState(reel?.shortDescription ?? "");
  const [file, setFile] = useState<File>();
  const [productIds, setProductIds] = useState(reel?.productIds ?? []);
  const [published, setPublished] = useState(reel?.published ?? false);
  const [search, setSearch] = useState("");
  const [localError, setLocalError] = useState<typeof errorCodes[number]>();
  const term = searchText(search);
  const matches = products.filter(({ name, skus, slug }) => searchText([name, slug, ...skus].join(" ")).includes(term));
  const canPublish = Boolean(reel ? reel.videoUrl : file) && productIds.length > 0;
  const selected = products.filter(({ id }) => productIds.includes(id));

  const save = useMutation({
    mutationFn: async (details: ReelDetails) => {
      if (reel) {
        return saveRequest({
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: reel.id, locale, details }),
        });
      }
      const form = new FormData();
      if (file) form.set("video", file);
      form.set("details", JSON.stringify(details));
      return saveRequest({ method: "POST", body: form });
    },
    onSuccess: () => onSaved(!reel),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.reset();
    if (!reel && (!file || !file.size || !REEL_VIDEO_TYPES.some((type) => type === file.type))) {
      setLocalError("invalidFile");
      return;
    }
    if (file && file.size > REEL_MAX_BYTES) {
      setLocalError("tooLarge");
      return;
    }
    const result = reelDetailsSchema.safeParse({ title, shortDescription, productIds, published: published && canPublish });
    if (!result.success) {
      setLocalError("invalid");
      return;
    }
    setLocalError(undefined);
    save.mutate(result.data);
  }

  const error = localError ?? errorCodes.find((code) => code === save.error?.message) ?? (save.isError ? "saveError" : undefined);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose(); }}>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto rounded-none sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t(reel ? "edit" : "upload")}</DialogTitle>
          <DialogDescription>{t(reel ? "editHelp" : "fileHelp")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          {reel?.videoUrl && (
            <video
              src={reel.videoUrl}
              poster={reel.posterUrl || undefined}
              aria-label={reel.title}
              controls
              playsInline
              preload="none"
              className="h-40 w-full bg-muted object-contain"
            />
          )}
          {reel?.socialUrl && (
            <a href={reel.socialUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline">
              {t("originalPost")} <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          )}
          {!reel && (
            <label className="grid gap-1 text-sm font-medium">
              {t("videoFile")}
              <Input
                type="file"
                accept={REEL_VIDEO_TYPES.join(",")}
                disabled={save.isPending}
                className={field}
                onChange={(event) => {
                  const next = event.target.files?.[0];
                  setFile(next);
                  setLocalError(undefined);
                  if (next && !title.trim()) setTitle(next.name.replace(/\.[^.]+$/, "").slice(0, 120));
                }}
              />
            </label>
          )}
          <label className="grid gap-1 text-sm font-medium">
            {t("videoTitle")}
            <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required disabled={save.isPending} className={field} />
          </label>
          <div className="space-y-1">
            <label className="grid gap-1 text-sm font-medium">
              {t("videoShortDescription")}
              <Textarea value={shortDescription} onChange={(event) => setShortDescription(event.target.value)}
                rows={2} maxLength={REEL_MAX_DESCRIPTION_LENGTH} disabled={save.isPending} aria-describedby={descriptionHintId} className="min-h-16 rounded-none" />
            </label>
            <p id={descriptionHintId} className="text-xs text-muted-foreground">
              {t("descriptionLength", { count: shortDescription.length, max: REEL_MAX_DESCRIPTION_LENGTH })}
            </p>
          </div>
          <fieldset disabled={save.isPending} className="min-w-0 space-y-1.5">
            <legend className="text-sm font-medium">{t("products")}</legend>
            {selected.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {selected.map(({ id, name }) => (
                  <button key={id} type="button" className={`${badge} inline-flex max-w-full items-center gap-1 hover:text-primary`}
                    onClick={() => setProductIds((current) => current.filter((tag) => tag !== id))} aria-label={t("removeTag", { name })}>
                    <span className="truncate">{name}</span><X className="size-3 shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
            <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
              aria-label={t("productSearch")} placeholder={t("productSearch")} className={field} />
            <div className="max-h-32 overflow-y-auto border border-border">
              {matches.length === 0 && <p className="p-2 text-xs text-muted-foreground">{t("noProducts")}</p>}
              {matches.map((product) => {
                const checked = productIds.includes(product.id);
                return (
                  <label key={product.id} className="flex items-start gap-2 border-b border-border px-2 py-1.5 text-sm last:border-b-0 hover:bg-muted">
                    <input type="checkbox" checked={checked} disabled={!checked && productIds.length >= REEL_MAX_PRODUCTS} className="mt-0.5 accent-primary"
                      onChange={() => setProductIds((ids) => checked ? ids.filter((id) => id !== product.id) : [...ids, product.id])} />
                    <span className="min-w-0 break-words">
                      {product.name}
                      {product.skus.length > 0 && <span className="block text-xs text-muted-foreground">{product.skus.slice(0, 4).join(" · ")}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
            {productIds.length >= REEL_MAX_PRODUCTS && <p className="text-xs text-muted-foreground">{t("tagLimit", { count: REEL_MAX_PRODUCTS })}</p>}
          </fieldset>
          <label className="flex gap-2 border border-border p-2 text-sm">
            <input type="checkbox" checked={published && canPublish} disabled={!canPublish || save.isPending}
              onChange={(event) => setPublished(event.target.checked)} className="mt-1 self-start accent-primary" />
            <span>
              <span className="block font-medium">{t("publish")}</span>
              <span className="block text-xs text-muted-foreground">{t("publishHelp")}</span>
            </span>
          </label>
          {error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-2">
            <Button size="xs" variant="ghost" className="rounded-none" type="button" disabled={save.isPending} onClick={onClose}>{t("cancel")}</Button>
            <Button size="xs" className="rounded-none" disabled={save.isPending} type="submit">
              {t(save.isPending ? (reel ? "saving" : "uploading") : (reel ? "save" : "upload"))}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function ReelsPage() {
  const locale = useLocale();
  const t = useTranslations("AdminReels");
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<Reel | "new">();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [saved, setSaved] = useState(false);
  const { data, isPending, isError, refetch } = useQuery<ReelsLibrary>({
    queryKey: ["admin-reels", locale],
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/admin/reels?locale=${encodeURIComponent(locale)}`, { signal });
      if (!response.ok) throw new Error("Reels library unavailable");
      return response.json();
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const products = data?.products ?? [];
  const productMap = new Map(products.map((product) => [product.id, product]));
  const term = searchText(search);
  const reels = data?.reels.filter((reel) => {
    if (filter === "untagged" && reel.productIds.length) return false;
    if (filter !== "all" && filter !== "untagged" && !reel.sources.includes(filter)) return false;
    const tags = reel.productIds.flatMap((id) => {
      const product = productMap.get(id);
      return product ? [product.name, ...product.skus] : [];
    });
    return searchText([reel.title, reel.shortDescription, ...tags].join(" ")).includes(term);
  }) ?? [];

  return (
    <section className="mx-auto w-full max-w-6xl space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h1>Reels</h1>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <Button size="sm" className="gap-1.5 rounded-none px-3" disabled={!data} onClick={() => { setSaved(false); setEditor("new"); }}>
          <Upload className="size-4" aria-hidden="true" /> {t("upload")}
        </Button>
      </header>
      <div className="flex flex-wrap items-center gap-2 border border-border bg-card p-2">
        <div className="relative min-w-44 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
            className={`${field} pl-8`} aria-label={t("search")} placeholder={t("search")} />
        </div>
        <select value={filter} onChange={(event) => setFilter(event.target.value as Filter)} aria-label={t("filter")}
          className="h-9 max-w-full rounded-none border border-input bg-background px-2 text-sm">
          {(["all", ...sources, "untagged"] as const).map((source) => <option key={source} value={source}>{t(source)}</option>)}
        </select>
        {data && <span className="ml-auto text-xs text-muted-foreground">{t("count", { shown: reels.length, total: data.reels.length })}</span>}
      </div>
      {saved && <p role="status" className="text-sm font-medium text-primary">{t("saved")}</p>}
      {isPending && (
        <div role="status" className="divide-y divide-border border border-border bg-card">
          <span className="sr-only">{t("loading")}</span>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex animate-pulse gap-3 p-2" aria-hidden="true">
              <div className="h-16 w-11 bg-muted" />
              <div className="flex flex-1 flex-col justify-center gap-2">
                <div className="h-3 w-1/2 bg-muted" /><div className="h-3 w-1/4 bg-muted" />
              </div>
            </div>
          ))}
        </div>
      )}
      {isError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 border border-border bg-card p-3 text-sm text-destructive">
          {t("loadError")} <Button variant="outline" size="xs" className="rounded-none" onClick={() => void refetch()}>{t("retry")}</Button>
        </div>
      )}
      {data && (
        <div className="divide-y divide-border border border-border bg-card">
          {reels.length === 0 && <p className="p-4 text-sm text-muted-foreground">{t(data.reels.length ? "noResults" : "empty")}</p>}
          {reels.map((reel) => (
            <article key={reel.id} className="flex items-center gap-2 p-2 sm:gap-3">
              <button type="button" onClick={() => { setSaved(false); setEditor(reel); }} aria-label={t("open", { title: reel.title })}
                className="relative flex h-16 w-11 shrink-0 items-center justify-center overflow-hidden border border-border bg-muted text-muted-foreground hover:text-primary">
                <Film className="size-4" aria-hidden="true" />
                {reel.posterUrl && (
                  // External posters come from the storefront video and product feeds.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={reel.posterUrl} alt="" loading="lazy" className="absolute inset-0 size-full object-cover"
                    onError={(event) => { event.currentTarget.hidden = true; }} />
                )}
              </button>
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="break-words !text-sm">{reel.title}</h2>
                {reel.shortDescription && <p className="line-clamp-2 break-words text-xs text-muted-foreground">{reel.shortDescription}</p>}
                <div className="flex flex-wrap gap-1">
                  {reel.sources.map((source) => <span key={source} className={badge}>{t(source)}</span>)}
                  {reel.published && <span className="rounded-sm bg-primary/10 px-1.5 py-0.5 text-xs text-primary">{t("published")}</span>}
                  {reel.saved && !reel.published && <span className={badge}>{t("draft")}</span>}
                  {reel.productIds.length === 0 && <span className={badge}>{t("untagged")}</span>}
                </div>
                {reel.productIds.length > 0 && (
                  <p className="break-words text-xs text-muted-foreground">
                    {reel.productIds.slice(0, 3).map((id) => productMap.get(id)?.name).join(" · ")}
                    {reel.productIds.length > 3 && ` · ${t("moreTags", { count: reel.productIds.length - 3 })}`}
                  </p>
                )}
              </div>
              <Button variant="ghost" size="xs" className="rounded-none px-2" onClick={() => { setSaved(false); setEditor(reel); }}>{t("edit")}</Button>
            </article>
          ))}
        </div>
      )}
      {editor && (
        <ReelEditor
          reel={editor === "new" ? undefined : editor}
          products={products}
          locale={locale}
          onClose={() => setEditor(undefined)}
          onSaved={(created) => {
            void queryClient.invalidateQueries({ queryKey: ["admin-reels"] });
            setEditor(undefined);
            setSaved(true);
            if (created) {
              setSearch("");
              setFilter("all");
            }
          }}
        />
      )}
    </section>
  );
}
