"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export function OrderCancelButton({ orderId }: { orderId: string }) {
  const t = useTranslations("Account");
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error("Failed to cancel order");
    },
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["order", orderId] }),
      queryClient.invalidateQueries({ queryKey: ["orders"] }),
    ]),
    onError: () => window.alert(t("orderCancelError")),
  });

  return (
    <Button
      variant="ghost"
      onClick={() => {
        if (window.confirm(t("confirmCancelOrder"))) cancel.mutate();
      }}
      disabled={cancel.isPending}
      className="h-9 rounded-lg px-3 text-sm font-medium text-destructive hover:bg-destructive/5 hover:text-destructive"
    >
      {cancel.isPending ? t("orderCancelling") : t("cancelOrder")}
    </Button>
  );
}
