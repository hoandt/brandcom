"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";

type DrawerSource = "header" | "product" | "reels";

const CartDrawerContext = createContext<{
  source: DrawerSource | null;
  open: (source: DrawerSource) => void;
  close: () => void;
} | null>(null);

export function CartDrawerProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [drawer, setDrawer] = useState<{ source: DrawerSource; pathname: string } | null>(null);
  const source = drawer?.pathname === pathname ? drawer.source : null;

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
