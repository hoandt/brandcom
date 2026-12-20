"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ShoppingBag } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import palette from "@/components/storefront/product-palette.module.css";

export function useStickyMobilePurchase(orderRef: RefObject<HTMLElement | null>, enabled: boolean) {
  const [orderInView, setOrderInView] = useState(false);

  useEffect(() => {
    const order = orderRef.current;
    if (!enabled || !order) return;
    const observer = new IntersectionObserver(([entry]) => setOrderInView(entry.isIntersecting));
    observer.observe(order);
    return () => observer.disconnect();
  }, [orderRef, enabled]);

  return enabled && !orderInView;
}

export function StickyMobileBar({ selection, qrPrice, label, onBuy }: {
  selection: string;
  qrPrice?: string;
  label: string;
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
    <div ref={bar} data-pdp-mobile-purchase className={`${palette.purchaseTheme} fixed inset-x-0 bottom-0 z-40 grid gap-2 border-t border-border bg-background/95 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-[0_-6px_24px_#1d1d1f0a] backdrop-blur-md lg:hidden`}>
      <div className="flex items-baseline justify-between gap-2 text-xs" aria-live="polite">
        <span className="min-w-0 text-muted-foreground">
          {t.rich("stickySelection", { selection, name: (chunks) => <strong className="font-semibold text-foreground">{chunks}</strong> })}
        </span>
        {qrPrice !== undefined && <span data-pdp-sticky-price className="shrink-0 font-medium whitespace-nowrap tabular-nums text-muted-foreground">{t("stickyQrPrice", { price: qrPrice })}</span>}
      </div>
      <Button type="button" onClick={onBuy} aria-controls="product-purchase" className={`${palette.purchaseButton} min-h-12 w-full gap-2 rounded-[0.55rem] px-2.5 py-2 text-center text-xs leading-snug font-semibold whitespace-normal focus-visible:ring-primary sm:text-sm`}>
        <ShoppingBag className="size-4 shrink-0" strokeWidth={1.7} aria-hidden="true" />
        {label}
      </Button>
    </div>
  );
}
