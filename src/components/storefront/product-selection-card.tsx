"use client";

import { useEffect, useState, type CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useCartDrawer } from "@/components/store/cart-drawer-context";
import { compareSizes, extractConsistentVariantAxes, getColorSwatch } from "@/lib/variant-attributes";
import { cn } from "@/lib/utils";
import { useCartStore } from "@/stores/cart-store";
import { ProductBogoBadge } from "./product-bogo-badge";
import styles from "./product-selection-card.module.css";

export type ProductGroup = "ao-dan" | "mieng-dan-nguc";

type SelectionVariant = {
  id: string;
  name: string;
  sku: string;
  amount: number;
  price: string;
  stock: number;
  image?: string;
  color?: string;
};

export type SelectionProduct = {
  id: string;
  slug: string;
  name: string;
  title: string;
  details: string;
  price: string;
  image?: string;
  framing?: { width: number; centerX?: number; centerY?: number; shadowTop?: number };
  badge?: "new" | "bestseller";
  bogoVariantId?: string;
  swatches: { id: string; label: string; hex: string }[];
  variants: SelectionVariant[];
  groups: ProductGroup[];
};

const imageSizes = "(min-width: 90rem) 320px, (min-width: 64rem) 25vw, 50vw";
const addButton = `${styles.quickAdd} group/add grid size-11 place-items-center rounded-full text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`;

export function ProductSelectionCard({ product, locale, initialVariantId, offerLabel, compact = false, sizes = imageSizes }: {
  product: SelectionProduct;
  locale: string;
  initialVariantId?: string;
  offerLabel?: string;
  compact?: boolean;
  sizes?: string;
}) {
  const t = useTranslations("Homepage.productSelection");
  const tHome = useTranslations("Homepage");
  const tProduct = useTranslations("Product");
  const tOffer = useTranslations("ProductOffer");
  const tPromotions = useTranslations("Promotions");
  const { open: openCartDrawer } = useCartDrawer();
  const [color, setColor] = useState<string>();
  const [open, setOpen] = useState(false);
  const [variantId, setVariantId] = useState<string>();
  const [feedback, setFeedback] = useState<{ kind: "added" | "stockLimit" }>();

  const preferredVariantId = initialVariantId ?? product.bogoVariantId;
  const variantQuery = preferredVariantId ? `?variant=${encodeURIComponent(preferredVariantId)}` : "";
  const href = `/${locale}/products/${product.slug}${variantQuery}#top`;
  const variants = color ? product.variants.filter((variant) => variant.color === color) : product.variants;
  const singleVariant = product.variants.length === 1 ? product.variants[0] : undefined;
  const canQuickAdd = product.variants.some((variant) => variant.stock > 0);
  const selected = variants.find((variant) => variant.id === variantId);
  const { parsed: parsedVariants, isConsistent: hasConsistentAxes } = extractConsistentVariantAxes(variants);
  const structuredVariants = hasConsistentAxes
    ? variants.map((variant, index) => ({
      ...variant,
      parsedColor: parsedVariants[index].color,
      parsedSize: parsedVariants[index].size,
      parsedPairCount: parsedVariants[index].pairCount,
    }))
    : [];
  const axisColors = hasConsistentAxes
    ? [...new Set(structuredVariants.map((variant) => variant.parsedColor).filter((value): value is string => value !== null))]
    : [];
  const axisSizes = hasConsistentAxes
    ? [...new Set(structuredVariants.map((variant) => variant.parsedSize).filter((value): value is string => value !== null))].sort(compareSizes)
    : [];
  const axisPairCounts = hasConsistentAxes
    ? [...new Set(structuredVariants.map((variant) => variant.parsedPairCount).filter((value): value is number => value !== null))].sort((a, b) => a - b)
    : [];
  const useAxisPicker = hasConsistentAxes && (axisColors.length > 0 || axisSizes.length > 0 || axisPairCounts.length > 0);
  const selectedStructured = structuredVariants.find((variant) => variant.id === variantId);

  function pickStructuredVariant(match: { color?: string | null; size?: string | null; pairCount?: number | null }) {
    const inStock = structuredVariants.filter((variant) => variant.stock > 0);
    const pool = inStock.filter((variant) =>
      (match.color === undefined || variant.parsedColor === match.color)
      && (match.size === undefined || variant.parsedSize === match.size)
      && (match.pairCount === undefined || variant.parsedPairCount === match.pairCount),
    );
    return (
      pool.find((variant) =>
        (match.color !== undefined || variant.parsedColor === selectedStructured?.parsedColor)
        && (match.size !== undefined || variant.parsedSize === selectedStructured?.parsedSize)
        && (match.pairCount !== undefined || variant.parsedPairCount === selectedStructured?.parsedPairCount),
      )
      ?? pool.find((variant) =>
        (match.size !== undefined || variant.parsedSize === selectedStructured?.parsedSize)
        && (match.color !== undefined || variant.parsedColor === selectedStructured?.parsedColor),
      )
      ?? pool[0]
    );
  }
  const selectedQuantity = useCartStore((state) => state.items.find((item) => item.variantId === variantId)?.quantity ?? 0);
  const atStockLimit = Boolean(selected && selectedQuantity >= selected.stock);
  const badge = offerLabel ?? (product.badge ? t(product.badge) : undefined);
  const hasBogo = Boolean(product.bogoVariantId && preferredVariantId === product.bogoVariantId && !offerLabel);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(undefined), 2600);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  function addVariant(variant: SelectionVariant) {
    const cart = useCartStore.getState();
    const quantity = cart.items.find((item) => item.variantId === variant.id)?.quantity ?? 0;
    if (quantity >= variant.stock) {
      setFeedback({ kind: "stockLimit" });
      return;
    }

    cart.addItem({
      variantId: variant.id,
      variantName: variant.name,
      sku: variant.sku,
      productName: product.name,
      productSlug: product.slug,
      price: variant.amount,
      quantity: 1,
      image: variant.image ?? product.image,
    });
    setFeedback({ kind: "added" });
    setOpen(false);
    openCartDrawer("header");
  }

  const quickAddLabel = t("quickAddFor", { product: product.title });
  const AddIcon = feedback?.kind === "added" ? Check : Plus;
  const quickAddIcon = (
    <span aria-hidden="true" className="grid size-8 place-items-center rounded-full border border-primary/10 bg-white/95 shadow-sm group-hover/add:bg-primary group-hover/add:text-primary-foreground">
      <AddIcon className="size-4" />
    </span>
  );
  const framing = product.framing;
  const framingStyle = framing ? {
    "--packshot-width": `${framing.width}%`,
    "--packshot-x": `-${framing.centerX ?? 50}%`,
    "--packshot-y": `-${framing.centerY ?? 50}%`,
    "--packshot-shadow-top": framing.shadowTop ? `${framing.shadowTop}%` : undefined,
  } as CSSProperties : undefined;

  return (
    <li className={cn(styles.card, "flex min-w-0 flex-col", compact && styles.compact)}>
      <div className={styles.frame}>
        <Link href={href} aria-label={product.name} className={`${styles.imageLink} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}>
          <div className={styles.imageLayer} style={framingStyle}>
            {product.image ? (
              framing ? (
                <Image src={product.image} alt={product.name} width={900} height={1200} sizes={sizes} className={styles.packshot} />
              ) : (
                <Image src={product.image} alt={product.name} fill sizes={sizes} className={styles.fallbackImage} />
              )
            ) : (
              <span className="absolute inset-0 grid place-items-center px-3 text-center text-sm text-muted-foreground">{tHome("imagePlaceholder")}</span>
            )}
            {framing?.shadowTop && <span aria-hidden="true" className={styles.contactShadow} />}
          </div>
        </Link>
        {hasBogo ? <ProductBogoBadge label={tPromotions("bogo")} /> : badge && (
          <span className="pointer-events-none absolute inset-x-3 top-3 font-sans text-[9px] font-medium tracking-[0.16em] text-primary uppercase">
            {badge}
          </span>
        )}

        {canQuickAdd && (singleVariant ? (
          <button type="button" className={addButton} title={quickAddLabel} aria-label={quickAddLabel} onClick={() => addVariant(singleVariant)}>
            {quickAddIcon}
          </button>
        ) : (
          <Dialog open={open} onOpenChange={(nextOpen) => {
            setOpen(nextOpen);
            if (nextOpen) {
              const preferred = variants.find(variant => variant.id === preferredVariantId && variant.stock > 0);
              const firstAvailable = variants.find(variant => variant.stock > 0);
              let bestDeal: SelectionVariant | undefined;
              if (useAxisPicker && axisPairCounts.length > 1) {
                const base = structuredVariants.find(variant => variant.stock > 0);
                if (base) {
                  bestDeal = structuredVariants
                    .filter(variant =>
                      variant.stock > 0
                      && variant.parsedColor === base.parsedColor
                      && variant.parsedSize === base.parsedSize
                      && variant.parsedPairCount !== null
                      && variant.parsedPairCount > 0,
                    )
                    .sort((a, b) => (a.amount / a.parsedPairCount!) - (b.amount / b.parsedPairCount!))[0];
                }
              }
              setVariantId(preferred?.id ?? (useAxisPicker ? (bestDeal ?? firstAvailable)?.id : (variants.length === 1 && variants[0].stock > 0 ? variants[0].id : undefined)));
            }
          }}>
            <DialogTrigger className={addButton} title={quickAddLabel} aria-label={quickAddLabel}>
              {quickAddIcon}
            </DialogTrigger>
            <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] gap-4 overflow-y-auto rounded-md bg-[#fbf8f3] p-5 sm:max-w-md sm:p-6">
              <div className="pr-8">
                <DialogTitle className="text-2xl leading-tight text-primary">{product.title}</DialogTitle>
                <DialogDescription className="mt-1.5">{selected ? selected.price : tProduct("variantLabel")}</DialogDescription>
              </div>
              <DialogClose render={<button type="button" aria-label={t("closeOptions")} className="absolute top-3 right-3 grid size-10 place-items-center rounded-sm text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary" />}>
                <X aria-hidden="true" className="size-4" />
              </DialogClose>
              {useAxisPicker ? (
                <div className="grid gap-3.5">
                  {axisColors.length > 0 && (
                    <fieldset className="min-w-0">
                      <legend className="mb-1.5 text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground/80">
                        {tOffer("colorChoice")}
                        {selectedStructured?.parsedColor && (
                          <span className="font-semibold normal-case tracking-normal text-foreground"> · {selectedStructured.parsedColor}</span>
                        )}
                      </legend>
                      <div className="flex flex-wrap gap-2">
                        {axisColors.map((optionColor) => {
                          const next = pickStructuredVariant({ color: optionColor });
                          const isSelected = selectedStructured?.parsedColor === optionColor;
                          const swatch = getColorSwatch(optionColor);
                          return (
                            <button
                              key={optionColor}
                              type="button"
                              aria-pressed={isSelected}
                              disabled={!next}
                              onClick={() => next && setVariantId(next.id)}
                              className={cn(
                                "inline-flex min-h-10 items-center gap-2 rounded-lg border-[1.5px] bg-background px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                                isSelected ? "border-primary bg-primary/5 text-primary" : "border-primary/20 text-foreground hover:border-primary/50",
                                !next && "cursor-not-allowed opacity-45 line-through",
                              )}
                            >
                              {swatch && <span aria-hidden="true" className="size-3.5 shrink-0 rounded-full border border-foreground/20" style={{ backgroundColor: swatch }} />}
                              <span>{optionColor}</span>
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                  )}
                  {axisSizes.length > 0 && (
                    <fieldset className="min-w-0">
                      <legend className="mb-1.5 text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground/80">
                        {tOffer("sizeChoice")}
                      </legend>
                      <div className="flex flex-wrap gap-2">
                        {axisSizes.map((optionSize) => {
                          const next = pickStructuredVariant({ size: optionSize });
                          const isSelected = selectedStructured?.parsedSize === optionSize;
                          return (
                            <button
                              key={optionSize}
                              type="button"
                              aria-pressed={isSelected}
                              disabled={!next}
                              onClick={() => next && setVariantId(next.id)}
                              className={cn(
                                "min-h-10 min-w-12 rounded-lg border-[1.5px] bg-background px-3.5 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                                isSelected ? "border-primary bg-primary/5 text-primary" : "border-primary/20 text-foreground hover:border-primary/50",
                                !next && "cursor-not-allowed opacity-45 line-through",
                              )}
                            >
                              {optionSize}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                  )}
                  {axisPairCounts.length > 0 && (
                    <fieldset className="min-w-0">
                      <legend className="mb-1.5 text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground/70">
                        {tOffer("bundleChoice")}
                      </legend>
                      <div className={cn("grid gap-2", axisPairCounts.length === 1 ? "grid-cols-1" : axisPairCounts.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
                        {axisPairCounts.map((count) => {
                          const match = structuredVariants.find((variant) =>
                            variant.parsedPairCount === count
                            && variant.parsedColor === (selectedStructured?.parsedColor ?? null)
                            && variant.parsedSize === (selectedStructured?.parsedSize ?? null),
                          );
                          const isOutOfStock = !match || match.stock <= 0;
                          const isSelected = selectedStructured?.parsedPairCount === count;
                          return (
                            <button
                              key={count}
                              type="button"
                              aria-pressed={isSelected}
                              disabled={isOutOfStock}
                              onClick={() => match && setVariantId(match.id)}
                              className={cn(
                                "relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border px-2.5 py-2 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                                isSelected
                                  ? "border-primary bg-white ring-1 ring-inset ring-primary shadow-[0_5px_14px_-4px_rgba(102,29,49,0.2)]"
                                  : "border-border/75 bg-white/65 hover:border-primary/45 hover:bg-white",
                                isOutOfStock && "cursor-not-allowed opacity-40",
                              )}
                            >
                              {isSelected && !isOutOfStock && (
                                <span aria-hidden="true" className="absolute top-1.5 right-1.5 grid size-4 place-items-center rounded-full bg-primary text-primary-foreground">
                                  <Check className="size-2.5" strokeWidth={3} />
                                </span>
                              )}
                              <span className={cn("text-xs font-medium", isSelected ? "text-primary/85" : "text-muted-foreground/75")}>
                                {tOffer("bundleQuantity", { count })}
                              </span>
                              <span className={cn("text-sm tabular-nums", isSelected ? "font-bold text-primary" : "font-semibold text-foreground/75")}>
                                {isOutOfStock ? tProduct("outOfStock") : match.price}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                  )}
                </div>
              ) : (
                <div role="group" aria-label={tProduct("variantLabel")} className="grid gap-2">
                  {variants.map((variant) => (
                    <button
                      key={variant.id}
                      type="button"
                      aria-pressed={variant.id === variantId}
                      disabled={variant.stock <= 0}
                      onClick={() => setVariantId(variant.id)}
                      className="flex min-h-11 items-center justify-between gap-3 rounded-sm border border-primary/15 px-3 py-2 text-left text-sm text-foreground hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-pressed:border-primary aria-pressed:bg-primary/5 disabled:opacity-55"
                    >
                      <span>{variant.name}</span>
                      <span className="shrink-0 text-xs tabular-nums text-primary">{variant.stock > 0 ? variant.price : tProduct("outOfStock")}</span>
                    </button>
                  ))}
                </div>
              )}
              {atStockLimit && <p role="status" className="text-sm text-muted-foreground">{t("stockLimit")}</p>}
              <button
                type="button"
                disabled={!selected || atStockLimit}
                onClick={() => { if (selected) addVariant(selected); }}
                className="min-h-11 rounded-sm bg-primary px-4 py-2 font-sans text-sm text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-45"
              >
                {selected ? `${tProduct("addToBag")} · ${selected.price}` : tProduct("addToBag")}
              </button>
            </DialogContent>
          </Dialog>
        ))}
        <span role="status" className={feedback ? "pointer-events-none absolute bottom-3.5 left-2 z-10 max-w-[calc(100%-3.5rem)] rounded-sm bg-white px-2 py-1 text-xs leading-tight text-primary shadow-sm" : "sr-only"}>
          {feedback && t(feedback.kind)}
        </span>
      </div>

      <div className={cn("flex flex-1 flex-col px-1", compact ? "mt-2" : "mt-4 lg:mt-5")}>
        <Link href={href} title={product.name} className="block min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
          <h3 className="m-0 line-clamp-2 break-words font-sans text-[15px] leading-[1.35] font-medium text-foreground transition-colors hover:text-primary">
            {product.title}
          </h3>
          {product.details && <p title={product.details} className={cn("truncate text-xs leading-relaxed text-muted-foreground", compact ? "mt-1" : "mt-1.5")}>{product.details}</p>}
        </Link>

        {product.swatches.length > 1 && (
          <div role="group" aria-label={t("colorsLabel")} className={cn("flex flex-wrap gap-1", compact ? "mt-1" : "mt-2.5")}>
            {product.swatches.map((swatch) => (
              <button
                key={swatch.id}
                type="button"
                title={swatch.label}
                aria-label={swatch.label}
                aria-pressed={color === swatch.id}
                onClick={() => setColor(color === swatch.id ? undefined : swatch.id)}
                className="grid size-7 place-items-center rounded-full border border-transparent focus-visible:outline-2 focus-visible:outline-primary aria-pressed:border-primary/70"
              >
                <span aria-hidden="true" className="size-3.5 rounded-full border border-foreground/15" style={{ backgroundColor: swatch.hex }} />
              </button>
            ))}
          </div>
        )}

        <p className={cn("mt-auto font-sans text-[15px] leading-5 font-semibold tracking-tight tabular-nums text-primary", compact ? "pt-1.5" : "pt-3.5")}>{product.price}</p>
      </div>
    </li>
  );
}
