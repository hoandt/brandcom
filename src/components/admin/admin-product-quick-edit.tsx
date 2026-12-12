"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ExternalLink, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type AdminProductStatus = "DRAFT" | "ACTIVE" | "ARCHIVED";

type AdminProductVariant = {
  id: string;
  name: string;
  sku: string;
  price: number;
  comparePrice: number | null;
  stock: number;
};

type AdminProductDetail = {
  id: string;
  name: string;
  slug: string;
  status: AdminProductStatus;
  overview: string;
  description: string;
  materials: string;
  care: string;
  variants: AdminProductVariant[];
};

type VariantDraft = {
  id: string;
  sku: string;
  name: string;
  price: string;
  comparePrice: string;
  stock: string;
};

export function AdminProductQuickEdit({
  productId,
  slug,
  locale,
  status,
}: {
  productId: string;
  slug: string;
  locale: string;
  status: string;
}) {
  const t = useTranslations("Product.adminQuickEdit");
  const router = useRouter();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"general" | "content">("general");
  const [name, setName] = useState("");
  const [productStatus, setProductStatus] = useState<AdminProductStatus>("ACTIVE");
  const [overview, setOverview] = useState("");
  const [description, setDescription] = useState("");
  const [materials, setMaterials] = useState("");
  const [care, setCare] = useState("");
  const [variants, setVariants] = useState<VariantDraft[]>([]);

  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 64rem)");
    const closeOnMobile = (event: MediaQueryListEvent) => {
      if (!event.matches) setOpen(false);
    };
    desktop.addEventListener("change", closeOnMobile);
    return () => desktop.removeEventListener("change", closeOnMobile);
  }, [open]);

  const fullEditHref = `/${locale}/admin/products/${productId}/edit`;

  const productQuery = useQuery<{ product: AdminProductDetail }>({
    queryKey: ["admin-product-quick-edit", productId],
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/admin/products/${encodeURIComponent(productId)}`, {
        signal,
      });
      if (!response.ok) throw new Error("Failed to load product");
      return response.json();
    },
    enabled: open,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    const product = productQuery.data?.product;
    if (!product || !open) return;
    setName(product.name);
    setProductStatus(product.status);
    setOverview(product.overview || "");
    setDescription(product.description || "");
    setMaterials(product.materials || "");
    setCare(product.care || "");
    setVariants(
      product.variants.map((v) => ({
        id: v.id,
        sku: v.sku,
        name: v.name,
        price: String(v.price),
        comparePrice: v.comparePrice !== null && v.comparePrice > 0 ? String(v.comparePrice) : "",
        stock: String(v.stock),
      })),
    );
  }, [open, productQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const savedStock = new Map(productQuery.data?.product.variants.map(({ id, stock }) => [id, stock]));
      const payload = {
        name: name.trim(),
        status: productStatus,
        overview,
        description,
        materials,
        care,
        variants: variants.map((v) => {
          const stock = Math.max(0, Math.floor(Number(v.stock) || 0));
          const expectedStock = savedStock.get(v.id);
          return {
            id: v.id,
            name: v.name.trim() || v.sku,
            price: Math.max(0, Number(v.price) || 0),
            comparePrice: v.comparePrice.trim() ? Math.max(0, Number(v.comparePrice) || 0) : null,
            ...(expectedStock !== undefined && stock !== expectedStock && { stock, expectedStock }),
          };
        }),
      };

      const response = await fetch(`/api/admin/products/${encodeURIComponent(productId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => null);
        if (err?.code === "stockChanged") {
          void queryClient.invalidateQueries({ queryKey: ["admin-product-quick-edit", productId], refetchType: "none" });
        }
        if (err?.code === "stockChanged" || err?.code === "allocatedStockMinimum" || err?.code === "stockWarehouseRequired") {
          throw new Error(t(err.code));
        }
        throw new Error(err?.error || t("saveError"));
      }
      return response.json();
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-product-quick-edit", productId] }),
        queryClient.invalidateQueries({ queryKey: ["product-activity", slug] }),
      ]);
      toast.success(t("saved"));
      setOpen(false);
      router.refresh();
    },
    onError: (error: Error) => {
      toast.error(error.message || t("saveError"));
    },
  });

  const updateVariant = (id: string, field: keyof VariantDraft, value: string) => {
    setVariants((current) =>
      current.map((variant) => (variant.id === id ? { ...variant, [field]: value } : variant)),
    );
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) return;
    saveMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger
          onClick={() => setTab("general")}
          render={<Button type="button" size="xs" variant="outline"
            className="fixed bottom-5 left-4 z-40 hidden h-auto min-h-14 w-12 flex-col gap-1 rounded-xl px-1 py-2 text-center text-[10px] leading-tight font-semibold tracking-normal whitespace-normal shadow-sm lg:inline-flex" />}
        >
          <Pencil className="size-4 shrink-0" aria-hidden="true" />
          {t("trigger")}
        </DialogTrigger>
        <DialogContent className="flex max-h-[min(88dvh,46rem)] flex-col gap-0 overflow-hidden rounded-2xl bg-white p-0 sm:max-w-2xl">
          <DialogHeader className="border-b border-border/70 px-5 pt-4 pb-3.5 pr-12">
            <DialogTitle className="text-base font-semibold text-foreground">
              {t("title")}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {t("subtitle")}
            </DialogDescription>
            {status !== "ACTIVE" && (
              <span className="w-fit rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                {status === "DRAFT" ? t("statusDraft") : t("statusArchived")}
              </span>
            )}
          </DialogHeader>

          {productQuery.isPending ? (
            <div className="space-y-4 p-5">
              <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                <Skeleton className="h-10 rounded-lg" />
                <Skeleton className="h-10 rounded-lg" />
              </div>
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
            </div>
          ) : productQuery.isError ? (
            <div className="flex flex-col items-center gap-3 p-8 text-center">
              <p className="text-sm text-destructive">{t("loadError")}</p>
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="rounded-lg"
                onClick={() => void productQuery.refetch()}
              >
                {t("retry")}
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center gap-1 border-b border-border/60 bg-muted/30 px-5 py-2">
                <button
                  type="button"
                  onClick={() => setTab("general")}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                    tab === "general"
                      ? "bg-white text-primary shadow-2xs ring-1 ring-border/75"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("tabGeneral")}
                </button>
                <button
                  type="button"
                  onClick={() => setTab("content")}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                    tab === "content"
                      ? "bg-white text-primary shadow-2xs ring-1 ring-border/75"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("tabContent")}
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                {tab === "general" ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10.5rem]">
                      <div className="grid gap-1.5">
                        <Label htmlFor="quick-edit-name" className="text-xs font-semibold">
                          {t("name")}
                        </Label>
                        <Input
                          id="quick-edit-name"
                          required
                          maxLength={200}
                          value={name}
                          onChange={(event) => setName(event.target.value)}
                          className="h-10 rounded-lg text-sm"
                        />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="quick-edit-status" className="text-xs font-semibold">
                          {t("status")}
                        </Label>
                        <select
                          id="quick-edit-status"
                          value={productStatus}
                          onChange={(event) =>
                            setProductStatus(event.target.value as AdminProductStatus)
                          }
                          className="h-10 rounded-lg border border-input bg-white px-3 text-sm outline-none focus-visible:border-primary/50 focus-visible:ring-3 focus-visible:ring-primary/15"
                        >
                          <option value="ACTIVE">{t("statusActive")}</option>
                          <option value="DRAFT">{t("statusDraft")}</option>
                          <option value="ARCHIVED">{t("statusArchived")}</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label className="text-xs font-semibold">{t("variants")}</Label>
                      <div className="space-y-2.5">
                        {variants.map((variant) => (
                          <div
                            key={variant.id}
                            className="space-y-2.5 rounded-xl border border-border/75 bg-muted/20 p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <Input
                                value={variant.name}
                                aria-label={t("variantName")}
                                onChange={(event) =>
                                  updateVariant(variant.id, "name", event.target.value)
                                }
                                className="h-9 flex-1 rounded-lg text-sm font-medium"
                              />
                              <span className="rounded-md bg-muted px-2 py-1 font-mono text-[11px] text-muted-foreground">
                                {variant.sku}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                                {t("price")}
                                <Input
                                  type="number"
                                  min={0}
                                  value={variant.price}
                                  onChange={(event) =>
                                    updateVariant(variant.id, "price", event.target.value)
                                  }
                                  className="h-9 rounded-lg px-2.5 text-sm tabular-nums"
                                />
                              </label>
                              <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                                {t("comparePrice")}
                                <Input
                                  type="number"
                                  min={0}
                                  value={variant.comparePrice}
                                  placeholder="—"
                                  onChange={(event) =>
                                    updateVariant(variant.id, "comparePrice", event.target.value)
                                  }
                                  className="h-9 rounded-lg px-2.5 text-sm tabular-nums"
                                />
                              </label>
                              <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                                {t("stock")}
                                <Input
                                  type="number"
                                  min={0}
                                  step={1}
                                  value={variant.stock}
                                  onChange={(event) =>
                                    updateVariant(variant.id, "stock", event.target.value)
                                  }
                                  className="h-9 rounded-lg px-2.5 text-sm tabular-nums"
                                />
                              </label>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3.5">
                    <div className="grid gap-1.5">
                      <Label htmlFor="quick-edit-overview" className="text-xs font-semibold">
                        {t("overview")}
                      </Label>
                      <Textarea
                        id="quick-edit-overview"
                        rows={3}
                        value={overview}
                        onChange={(event) => setOverview(event.target.value)}
                        className="rounded-lg text-sm"
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="quick-edit-description" className="text-xs font-semibold">
                        {t("description")}
                      </Label>
                      <Textarea
                        id="quick-edit-description"
                        rows={5}
                        value={description}
                        onChange={(event) => setDescription(event.target.value)}
                        className="rounded-lg text-sm"
                      />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="grid gap-1.5">
                        <Label htmlFor="quick-edit-materials" className="text-xs font-semibold">
                          {t("materials")}
                        </Label>
                        <Textarea
                          id="quick-edit-materials"
                          rows={3}
                          value={materials}
                          onChange={(event) => setMaterials(event.target.value)}
                          className="rounded-lg text-sm"
                        />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="quick-edit-care" className="text-xs font-semibold">
                          {t("care")}
                        </Label>
                        <Textarea
                          id="quick-edit-care"
                          rows={3}
                          value={care}
                          onChange={(event) => setCare(event.target.value)}
                          className="rounded-lg text-sm"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <DialogFooter className="mx-0 mb-0 flex flex-wrap items-center justify-between gap-2 rounded-b-2xl border-t border-border/70 bg-muted/30 px-5 py-3.5 sm:flex-row sm:justify-between">
                <Link
                  href={fullEditHref}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  {t("fullEditor")}
                </Link>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={saveMutation.isPending}
                    onClick={() => setOpen(false)}
                    className="h-9 rounded-lg px-3.5 text-xs tracking-normal"
                  >
                    {t("cancel")}
                  </Button>
                  <Button
                    type="submit"
                    size="xs"
                    disabled={saveMutation.isPending || !name.trim()}
                    className="h-9 rounded-lg px-4 text-xs font-semibold tracking-normal"
                  >
                    {saveMutation.isPending && (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                    )}
                    {t(saveMutation.isPending ? "saving" : "save")}
                  </Button>
                </div>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
    </Dialog>
  );
}
