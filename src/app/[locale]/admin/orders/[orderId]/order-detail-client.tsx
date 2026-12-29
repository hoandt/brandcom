"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

type OrderDetailClientProps = {
  orderId: string;
  initialOrderStatus: string;
  initialPaymentStatus: string;
};

export function OrderDetailClient({
  orderId,
  initialOrderStatus,
  initialPaymentStatus,
}: OrderDetailClientProps) {
  const [orderStatus, setOrderStatus] = useState(initialOrderStatus);
  const [paymentStatus, setPaymentStatus] = useState(initialPaymentStatus);
  const queryClient = useQueryClient();
  const changed = orderStatus !== initialOrderStatus || paymentStatus !== initialPaymentStatus;

  const update = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderStatus: orderStatus !== initialOrderStatus ? orderStatus : undefined,
          paymentStatus: paymentStatus !== initialPaymentStatus ? paymentStatus : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Failed to update status");
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "order", orderId] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }),
        queryClient.invalidateQueries({ queryKey: ["order", orderId] }),
        queryClient.invalidateQueries({ queryKey: ["orders"] }),
      ]);
      alert("Order status updated successfully!");
    },
    onError: (error) => alert(error.message),
  });

  return (
    <div className="bg-card border rounded-none p-3 shadow-none space-y-3">
      <h3 className="font-bold text-xs uppercase tracking-widest border-b pb-2">
        Manage Statuses
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Order Status Select */}
        <div className="grid gap-1.5">
          <Label htmlFor="orderStatus" className="text-xs uppercase tracking-widest font-bold">
            Order Status
          </Label>
          <select
            id="orderStatus"
            value={orderStatus}
            onChange={(e) => setOrderStatus(e.target.value)}
            className="h-9 border rounded-none bg-background px-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="PROCESSING">PROCESSING</option>
            <option value="SHIPPED">SHIPPED</option>
            <option value="DELIVERED">DELIVERED</option>
            <option value="CANCELLED">CANCELLED (Restores Stock)</option>
          </select>
        </div>

        {/* Payment Status Select */}
        <div className="grid gap-1.5">
          <Label htmlFor="paymentStatus" className="text-xs uppercase tracking-widest font-bold">
            Payment Status
          </Label>
          <select
            id="paymentStatus"
            value={paymentStatus}
            onChange={(e) => setPaymentStatus(e.target.value)}
            className="h-9 border rounded-none bg-background px-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="PENDING">PENDING</option>
            <option value="PAID">PAID</option>
            <option value="REFUNDED">REFUNDED</option>
          </select>
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t">
        <Button
          type="button"
          onClick={() => update.mutate()}
          disabled={!changed || update.isPending}
          className="h-9 px-6 rounded-none uppercase tracking-wider text-xs font-bold"
        >
          {update.isPending ? "Updating..." : "Save Status Changes"}
        </Button>
      </div>
    </div>
  );
}
