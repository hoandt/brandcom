"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { bankCheckoutCookie, bankCheckoutReceiptSchema, checkoutPaymentPath, vietQrCheckoutKeyStorage } from "@/lib/vietqr-checkout-navigation";
import { useCartStore } from "@/stores/cart-store";

export function useBankCheckoutRecovery(paymentOrder: string | null) {
  const locale = useLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Recover orders from older checkout tabs that submitted a bank handoff.
  useEffect(() => {
    function recoverBankCheckout() {
      if (document.visibilityState !== "visible") return;
      const cookie = document.cookie.split("; ").find((entry) => entry.startsWith(`${bankCheckoutCookie}=`));
      if (!cookie) return;

      try {
        const receipt = bankCheckoutReceiptSchema.safeParse(JSON.parse(decodeURIComponent(cookie.slice(bankCheckoutCookie.length + 1))));
        if (!receipt.success) return;
        const { checkoutKey, orderId } = receipt.data;
        let currentKey: string | null = null;
        try {
          currentKey = sessionStorage.getItem(vietQrCheckoutKeyStorage);
        } catch {
          // Match the pending submission or saved order when storage is disabled.
        }
        if (paymentOrder ? orderId !== paymentOrder : checkoutKey !== currentKey) return;
        document.cookie = `${bankCheckoutCookie}=; Max-Age=0; Path=/${locale}/checkout`;
        if (currentKey === checkoutKey) {
          try {
            sessionStorage.removeItem(vietQrCheckoutKeyStorage);
          } catch {
            // The payment page can still load the saved order.
          }
        }
        useCartStore.getState().clearCart();
        void queryClient.invalidateQueries({ queryKey: ["orders"], refetchType: "none" });

        if (!paymentOrder) router.replace(checkoutPaymentPath(locale, orderId));
      } catch {
        // The saved order is still available when the browser blocks storage.
      }
    }

    recoverBankCheckout();
    window.addEventListener("pageshow", recoverBankCheckout);
    document.addEventListener("visibilitychange", recoverBankCheckout);
    return () => {
      window.removeEventListener("pageshow", recoverBankCheckout);
      document.removeEventListener("visibilitychange", recoverBankCheckout);
    };
  }, [locale, paymentOrder, queryClient, router]);
}
