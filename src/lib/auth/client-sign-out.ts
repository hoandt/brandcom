"use client";

import { signOut } from "next-auth/react";
import { useCartStore } from "@/stores/cart-store";

export function signOutAndClearCart(options?: Parameters<typeof signOut>[0]) {
  useCartStore.getState().clearCart();
  useCartStore.persist.clearStorage();
  return signOut(options);
}
