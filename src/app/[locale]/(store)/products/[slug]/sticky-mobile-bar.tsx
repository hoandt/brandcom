"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ShoppingBag } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import palette from "@/components/storefront/product-palette.module.css";

export function useStickyMobilePurchase(anchor: RefObject<HTMLButtonElement | null>, enabled: boolean) {
  const [showPurchase, setShowPurchase] = useState(false);

  useEffect(() => {
    const button = anchor.current;
    if (!enabled || !button) return;
    const update = () => setShowPurchase(button.getBoundingClientRect().bottom <= 0);
    const observer = new IntersectionObserver(update);
    observer.observe(button);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    document.addEventListener("visibilitychange", update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [anchor, enabled]);

  return enabled && showPurchase;
}

export function StickyMobileBar({ selection, qrPrice, label, disabled, onBuy }: {
  selection: string;
  qrPrice?: string;
  label: string;
  disabled: boolean;
  onBuy: () => void;
}) {
  const t = useTranslations("ProductOffer");
  const bar = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = bar.current;
    const storefront = element?.closest<HTMLElement>("[data-storefront-layout]");
    if (!element || !storefront) return;

    const updateHeight = () => storefront.style.setProperty("--pdp-sticky-purchase-height", `${element.offsetHeight}px`);
    const observer = new ResizeObserver(updateHeight);
    observer.observe(element, { box: "border-box" });
    updateHeight();

    return () => {
      observer.disconnect();
      storefront.style.removeProperty("--pdp-sticky-purchase-height");
    };
  }, []);

  return (
    <div ref={bar} data-pdp-mobile-purchase className="fixed inset-x-0 bottom-0 z-40 grid gap-2 border-t border-border bg-background/95 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-[0_-6px_24px_#1d1d1f0a] backdrop-blur-md lg:hidden">
      <div className="flex items-baseline justify-between gap-2 text-xs" aria-live="polite">
        <span className="min-w-0 text-muted-foreground">
          {t.rich("stickySelection", { selection, name: (chunks) => <strong className="font-semibold text-foreground">{chunks}</strong> })}
        </span>
        {qrPrice !== undefined && <span data-pdp-sticky-price className="shrink-0 font-medium whitespace-nowrap tabular-nums text-muted-foreground">{t("stickyQrPrice", { price: qrPrice })}</span>}
      </div>
      <Button type="button" onClick={onBuy} disabled={disabled} className={`${palette.purchaseButton} min-h-12 w-full gap-2 rounded-[0.55rem] px-2.5 py-2 text-center text-xs leading-snug font-semibold whitespace-normal focus-visible:ring-primary sm:text-sm`}>
        <ShoppingBag className="size-4 shrink-0" strokeWidth={1.7} aria-hidden="true" />
        {label}
      </Button>
    </div>
  );
}
