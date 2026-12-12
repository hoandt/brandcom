"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { brandConfig } from "@/lib/brand-config";
import { isProductDetailsPath } from "./product-urgency";
import styles from "./zalo-chat-widget.module.css";

const launcherMaxHeight = 80;

declare global {
  interface Window {
    ZaloSocialSDK?: {
      reload?: () => void;
    };
  }
}

export function ZaloChatWidget({ locale }: { locale: string }) {
  const pathname = usePathname();
  const isReels = pathname === `/${locale}/reels`;
  const widget = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = widget.current;
    if (isReels || !element) return;

    // The SDK makes the same element taller when the chat window opens.
    const updateLauncher = () => {
      const height = element.offsetHeight;
      element.toggleAttribute("data-zalo-launcher", height > 0 && height <= launcherMaxHeight);
    };
    const observer = new ResizeObserver(updateLauncher);
    observer.observe(element, { box: "border-box" });
    window.ZaloSocialSDK?.reload?.();
    updateLauncher();

    return () => observer.disconnect();
  }, [isReels]);

  useEffect(() => {
    const element = widget.current;
    const layout = element?.closest("[data-storefront-layout]");
    if (!element || !layout || !isProductDetailsPath(pathname)) return;

    const mobile = window.matchMedia("(width < 64rem)");
    const clearance = 8;
    let frame = 0;
    let offset = 0;

    const update = () => {
      const estimate = layout.querySelector("[data-pdp-delivery-estimate]");
      let nextOffset = 0;
      if (mobile.matches && estimate && element.hasAttribute("data-zalo-launcher")) {
        const delivery = estimate.getBoundingClientRect();
        const launcher = element.getBoundingClientRect();
        const dockBottom = launcher.bottom + offset;
        if (
          launcher.left < delivery.right && launcher.right > delivery.left &&
          launcher.top + offset < delivery.bottom + clearance && dockBottom > delivery.top - clearance
        ) {
          nextOffset = Math.ceil(dockBottom - delivery.top + clearance);
        }
      }
      if (nextOffset !== offset) {
        offset = nextOffset;
        element.style.setProperty("--pdp-zalo-delivery-offset", `${offset}px`);
      }
    };

    function schedule() {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(update);
    }

    const observer = new ResizeObserver(schedule);
    observer.observe(layout);
    observer.observe(element);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    schedule();

    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      element.style.removeProperty("--pdp-zalo-delivery-offset");
    };
  }, [pathname]);

  if (isReels) return null;

  return (
    <>
      <div
        ref={widget}
        className={`zalo-chat-widget ${styles.widget}`}
        data-oaid={brandConfig.zaloOfficialAccountId}
        data-welcome-message="Bạn cần hỗ trợ gì ạ?"
        data-autopopup="3"
        data-width=""
        data-height=""
      />
      <Script
        id="zalo-chat-sdk"
        src="https://sp.zalo.me/plugins/sdk.js"
        strategy="afterInteractive"
      />
    </>
  );
}
