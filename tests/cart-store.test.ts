import assert from "node:assert/strict";
import { test } from "node:test";
import { brandConfig } from "../src/lib/brand-config";

test("a stale storefront tab preserves the saved guest cart when prices refresh before sign-in", async (t) => {
  const records = new Map<string, string>();
  const storage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
    removeItem: (key: string) => records.delete(key),
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); });

  const { useCartStore } = await import("../src/stores/cart-store");
  const items = [
    { variantId: "small", productName: "Top", sku: "TOP-S", price: 100_000, quantity: 2 },
    { variantId: "large", productName: "Top", sku: "TOP-L", price: 120_000, quantity: 3 },
  ];
  const saved = JSON.stringify({ state: { items }, version: 0 });
  storage.setItem(brandConfig.cartStorageKey, saved);

  useCartStore.getState().syncPrices({ small: 100_000 });
  assert.equal(storage.getItem(brandConfig.cartStorageKey), saved);
  await useCartStore.persist.rehydrate();
  assert.deepEqual(useCartStore.getState().items, items);

  useCartStore.getState().syncPrices({ small: 95_000 });
  await useCartStore.persist.rehydrate();
  assert.deepEqual(useCartStore.getState().items, [{ ...items[0], price: 95_000 }, items[1]]);

  storage.removeItem(brandConfig.cartStorageKey);
  await useCartStore.persist.rehydrate();
  assert.deepEqual(useCartStore.getState().items, []);
});
