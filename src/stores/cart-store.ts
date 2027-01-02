import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { brandConfig } from '@/lib/brand-config';

export type CartItem = {
  variantId: string;
  productName: string;
  variantName?: string;
  sku: string;
  price: number;
  quantity: number;
  image?: string;
  productSlug?: string;
};

type CartState = {
  items: CartItem[];
  addItem: (item: CartItem) => void;
  addItems: (items: CartItem[]) => void;
  removeItem: (variantId: string) => void;
  updateQuantity: (variantId: string, quantity: number) => void;
  syncPrices: (prices: Record<string, number>) => void;
  replaceOne: (oldVariantId: string, replacement: CartItem, maxQuantity: number) => boolean;
  clearCart: () => void;
};

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      addItem: (item) => get().addItems([item]),
      addItems: (newItems) =>
        set((state) => {
          const items = newItems.reduce((cart, item) => {
            if (!cart.some((entry) => entry.variantId === item.variantId)) return [...cart, item];
            return cart.map((entry) => entry.variantId === item.variantId
              ? { ...entry, price: item.price, quantity: entry.quantity + item.quantity }
              : entry);
          }, state.items);
          return { items };
        }),
      removeItem: (variantId) =>
        set((state) => ({
          items: state.items.filter((i) => i.variantId !== variantId),
        })),
      updateQuantity: (variantId, quantity) =>
        set((state) => ({
          items: state.items.map((i) =>
            i.variantId === variantId ? { ...i, quantity } : i
          ),
        })),
      syncPrices: (prices) => {
        let changed = false;
        const items = get().items.map((item) => {
          const price = prices[item.variantId];
          if (!Number.isFinite(price) || price < 0 || price === item.price) return item;
          changed = true;
          return { ...item, price };
        });
        if (changed) set({ items });
      },
      replaceOne: (oldVariantId, replacement, maxQuantity) => {
        if (oldVariantId === replacement.variantId) return false;
        const { items } = get();
        const original = items.find((item) => item.variantId === oldVariantId);
        const target = items.find((item) => item.variantId === replacement.variantId);
        if (!original || original.quantity < 1 || (target?.quantity ?? 0) >= maxQuantity) return false;

        const nextItems = items
          .filter((item) => item.variantId !== oldVariantId || item.quantity > 1)
          .map((item) => {
            if (item.variantId === oldVariantId) return { ...item, quantity: item.quantity - 1 };
            if (item.variantId === replacement.variantId) return { ...replacement, quantity: item.quantity + 1 };
            return item;
          });
        set({ items: target ? nextItems : [...nextItems, { ...replacement, quantity: 1 }] });
        return true;
      },
      clearCart: () => set({ items: [] }),
    }),
    {
      name: brandConfig.cartStorageKey,
      merge: (persisted, current) => ({
        ...current,
        items: (persisted as Pick<CartState, 'items'> | undefined)?.items ?? [],
      }),
    }
  )
);
