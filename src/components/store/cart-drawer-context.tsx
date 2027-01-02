"use client";

import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useCartStore } from "@/stores/cart-store";

type DrawerSource = "header" | "product" | "reels";

const CartDrawerContext = createContext<{
  source: DrawerSource | null;
  open: (source: DrawerSource) => void;
  close: () => void;
} | null>(null);

export function CartDrawerProvider({ children, userId }: { children: ReactNode; userId?: string }) {
  const pathname = usePathname();
  const [drawer, setDrawer] = useState<{ source: DrawerSource; pathname: string } | null>(null);
  const source = drawer?.pathname === pathname ? drawer.source : null;

  // Restore the guest cart before product effects can persist refreshed prices.
  useLayoutEffect(() => {
    const storage = useCartStore.persist;
    if (!storage) return;

    const restoreCart = () => { void storage.rehydrate(); };
    function onStorage(event: StorageEvent) {
      if (event.storageArea === window.localStorage && (event.key === storage.getOptions().name || event.key === null)) {
        restoreCart();
      }
    }

    restoreCart();
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", restoreCart);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", restoreCart);
    };
  }, [userId]);

  if (drawer && drawer.pathname !== pathname) {
    setDrawer(null);
  }

  return (
    <CartDrawerContext.Provider value={{
      source,
      open: (source) => setDrawer({ source, pathname }),
      close: () => setDrawer(null),
    }}>
      {children}
    </CartDrawerContext.Provider>
  );
}

export function useCartDrawer() {
  const drawer = useContext(CartDrawerContext);
  if (!drawer) throw new Error("useCartDrawer requires CartDrawerProvider");
  return drawer;
}
