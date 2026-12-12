"use client";

import { ChevronDown, ShoppingBag } from "lucide-react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import type { ReelProduct } from "@/lib/reels";
import styles from "./reels-viewer.module.css";

export function ReelProductOverlay({ products, onBuy, buying }: {
  products: ReelProduct[];
  onBuy: (slug: string, trigger: HTMLElement) => void;
  buying: boolean;
}) {
  const t = useTranslations("ReelsPage");
  const [index, setIndex] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const expand = useRef<HTMLButtonElement>(null);
  const collapse = useRef<HTMLButtonElement>(null);
  const product = products[index] ?? products[0];
  if (!product) return null;

  function toggle(next: boolean) {
    setCollapsed(next);
    requestAnimationFrame(() => (next ? expand.current : collapse.current)?.focus({ preventScroll: true }));
  }

  const photo = (
    <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-white/10">
      {product.image ? <Image src={product.image} alt="" fill sizes="36px" className="object-cover" /> : <ShoppingBag size={16} aria-hidden />}
    </span>
  );

  return collapsed ? (
    <button ref={expand} type="button" className={`${styles.hudPill} ${styles.productPill}`} aria-expanded={false}
      aria-label={t("expandProduct")} onClick={() => toggle(false)}>
      {photo} <span className="truncate">{product.price}</span>
    </button>
  ) : (
    <div className={styles.productCard}
      onPointerDown={(event) => {
        swipe.current = null;
        if (products.length < 2 || event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return;
        swipe.current = { x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerUp={(event) => {
        const start = swipe.current;
        swipe.current = null;
        if (!start) return;
        const x = event.clientX - start.x;
        if (Math.abs(x) > 32 && Math.abs(x) > Math.abs(event.clientY - start.y)) {
          setIndex((current) => (current + (x < 0 ? 1 : -1) + products.length) % products.length);
        }
      }}
      onPointerCancel={() => { swipe.current = null; }}>
      <div className="flex min-w-0 items-center gap-2 pl-2">
        {photo}
        <div className="min-w-0 flex-1">
          <p className="m-0 line-clamp-2 text-xs font-semibold leading-tight">{product.title}</p>
          <p className="m-0 mt-0.5 truncate text-[11px] text-white/85">{product.price}</p>
        </div>
        <button ref={collapse} type="button" aria-label={t("collapseProduct")} aria-expanded
          className={styles.cardClose} onClick={() => toggle(true)}><ChevronDown size={17} aria-hidden /></button>
      </div>
      <div className="flex items-center justify-between gap-1 pl-1 pr-2 pb-1">
        {products.length > 1 ? (
          <div className={styles.productDots} role="group" aria-label={t("taggedProducts")}>
            {products.map((item, position) => (
              <button key={item.slug} type="button" aria-label={item.title} aria-pressed={position === index} onClick={() => setIndex(position)}><span aria-hidden /></button>
            ))}
          </div>
        ) : <span />}
        <button type="button" aria-haspopup="dialog" aria-expanded={buying} className={styles.buyButton}
          onClick={(event) => onBuy(product.slug, event.currentTarget)}>{t("buy")}</button>
      </div>
    </div>
  );
}
