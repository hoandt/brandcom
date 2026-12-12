"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, ShoppingBag } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCartDrawer } from "@/components/store/cart-drawer-context";
import { productActivityQueryOptions, useStorefrontHydration } from "@/components/storefront/product-urgency";
import { Button } from "@/components/ui/button";
import { getBogoDiscount } from "@/lib/voucher/bogo";
import { cartVouchersQueryOptions } from "@/lib/voucher/cart-vouchers";
import { useCartStore, type CartItem } from "@/stores/cart-store";

export type PromotionItem = CartItem & { productSlug: string };

export function PromotionItemsButton({ items, code, total, label, disabled, onAdded }: {
  items: PromotionItem[];
  code: string;
  total: number;
  label?: string;
  disabled?: boolean;
  onAdded?: () => void;
}) {
  const t = useTranslations("Promotions");
  const queryClient = useQueryClient();
  const router = useRouter();
  const { open } = useCartDrawer();
  const hydrated = useStorefrontHydration();

  const addPair = useMutation({
    mutationFn: async () => {
      const ids = new Set([...items, ...useCartStore.getState().items].map(({ variantId }) => variantId));
      const voucherQuery = cartVouchersQueryOptions([...ids]);
      const [offers, activities] = await Promise.all([
        queryClient.fetchQuery({ ...voucherQuery, staleTime: 0 }),
        Promise.all(items.map(({ productSlug }) =>
          queryClient.fetchQuery({ ...productActivityQueryOptions(productSlug), staleTime: 0 }))),
      ]).catch(() => { throw new Error(t("pairCheckFailed")); });
      const { items: cart, addItems } = useCartStore.getState();
      if (cart.some(({ variantId }) => !ids.has(variantId))) throw new Error(t("pairCheckFailed"));
      const quantities = new Map<string, number>();
      for (const item of items) {
        quantities.set(item.variantId, (quantities.get(item.variantId) ?? 0) + item.quantity);
      }
      const updated = items.map((item, index) => {
        const activity = activities[index];
        const inCart = cart.find(({ variantId }) => variantId === item.variantId)?.quantity ?? 0;
        if (!(activity.stock[item.variantId] >= inCart + (quantities.get(item.variantId) ?? 0))) {
          throw new Error(t("pairUnavailable"));
        }
        const price = activity.prices[item.variantId];
        if (price !== item.price) throw new Error(t("pairChanged"));
        return { ...item, price };
      });
      const addedSubtotal = updated.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const cartSubtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const prices = new Map(updated.map(item => [item.variantId, item.price]));
      const updatedCart = cart.map(item => ({ ...item, price: prices.get(item.variantId) ?? item.price }));
      const nextCart = [...updatedCart, ...updated];
      const nextSubtotal = nextCart.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const currentDiscount = getBogoDiscount(offers, cart, cartSubtotal);
      const nextDiscount = getBogoDiscount(offers, nextCart, nextSubtotal);
      const currentOffer = offers.find(offer => offer.code === code);
      const scoped = currentOffer ? [currentOffer] : [];
      const earned = getBogoDiscount(scoped, nextCart, nextSubtotal) - getBogoDiscount(scoped, cart, cartSubtotal);
      const expected = addedSubtotal - total;
      if (earned < expected || !earned) throw new Error(t("pairChanged"));
      if (nextDiscount - currentDiscount < expected) throw new Error(t("pairConflict"));
      addItems(updated);
    },
    onSuccess: () => {
      onAdded?.();
      open("header");
    },
    onError: (error) => {
      if (error.message === t("pairChanged")) {
        void queryClient.invalidateQueries({ queryKey: ["promotion-rewards"] });
        router.refresh();
      }
    },
  });

  const Icon = addPair.isPending ? LoaderCircle : ShoppingBag;
  return (
    <div className="min-w-0">
      <Button type="button" disabled={disabled || !hydrated || addPair.isPending} onClick={() => addPair.mutate()}
        className="h-11 w-full gap-2 px-4 text-sm font-semibold sm:w-auto">
        <Icon className={addPair.isPending ? "size-4 animate-spin" : "size-4"} aria-hidden="true" />
        {addPair.isPending ? t("checkingPair") : label ?? t("addPair")}
      </Button>
      {addPair.isError && (
        <p role="alert" className="mt-2 text-xs text-primary">{addPair.error.message || t("pairUnavailable")}</p>
      )}
    </div>
  );
}
