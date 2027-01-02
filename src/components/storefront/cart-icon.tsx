"use client";

import { useRouter } from "next/navigation";
import { openStoreCheckout } from "@/lib/swifthub-affiliate";
import { ShoppingBag } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useCartStore } from "@/stores/cart-store";
import { CartDrawer } from "@/components/store/cart-drawer";
import { useCartDrawer } from "@/components/store/cart-drawer-context";
import { cn } from "@/lib/utils";

export function CartIcon({ placement = "header", className }: { placement?: "header" | "reels"; className?: string }) {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations("Navbar");
  const { source, open, close } = useCartDrawer();
  const [mounted, setMounted] = useState(false);
  const storedItems = useCartStore((state) => state.items);
  const removeItem = useCartStore((state) => state.removeItem);
  const items = mounted ? storedItems : [];
  const count = items.reduce((total, item) => total + item.quantity, 0);
  const isReels = placement === "reels";
  const isOpen = source === placement;
  const { data } = useQuery<{ settings: { currency: string } }>({
    queryKey: ["store-settings"],
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/settings", { signal });
      if (!response.ok) throw new Error("Failed to load store settings");
      return response.json();
    },
    enabled: isOpen && items.length > 0,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <CartDrawer
      open={isOpen}
      onOpenChange={(next) => next ? open(placement) : close()}
      items={items}
      currency={data?.settings.currency || "VND"}
      subtotal={items.reduce((total, item) => total + item.price * item.quantity, 0)}
      onRemove={removeItem}
      onCheckout={() => {
        close();
        openStoreCheckout(locale, router);
      }}
      trigger={
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("cartAction", { count })}
          className={cn("relative size-11", isReels
            ? "rounded-full border border-white/30 bg-black/35 text-white backdrop-blur-sm hover:bg-black/55 hover:text-white focus-visible:ring-white"
            : "text-foreground hover:bg-stone-100 hover:text-foreground sm:ml-1.5", className)}
        >
          <ShoppingBag className="size-5" strokeWidth={1.65} aria-hidden="true" />
          {count > 0 && (
            <span
              aria-hidden="true"
              className={cn("absolute top-1 right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 text-[0.5625rem] leading-none font-semibold text-white",
                isReels ? "bg-primary" : "bg-stone-800")}
            >
              {count > 99 ? "99+" : count}
            </span>
          )}
        </Button>
      }
    />
  );
}
