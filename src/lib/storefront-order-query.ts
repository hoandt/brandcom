import { queryOptions, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import type { VietQrPaymentDetails } from "@/lib/vietqr";

export class OrderSignInRequired extends Error {}

interface OrderItem {
  id: string;
  variantId: string;
  productName: string;
  variantName: string | null;
  sku: string;
  quantity: number;
  price: string | number;
}

interface StorefrontOrderDetails {
  order: {
    id: string;
    orderNumber: string;
    orderStatus: string;
    paymentStatus: string;
    paymentMethod: string;
    createdAt?: string;
    transferReportedAt?: string | null;
    customerName: string;
    customerPhone: string;
    address: string;
    ward?: string | null;
    district?: string | null;
    province?: string | null;
    shippingCarrier?: string | null;
    subtotal: string | number;
    shippingFee: string | number;
    discount: string | number;
    totalAmount: string | number;
    items: OrderItem[];
  };
  variantMap?: Record<string, { product?: { slug: string; images?: { url: string }[] } }>;
  vietQr?: VietQrPaymentDetails | null;
}

export function isPendingVietQrOrder(order?: Pick<StorefrontOrderDetails["order"], "paymentMethod" | "paymentStatus" | "orderStatus">) {
  return Boolean(order && (order.paymentMethod === "VNPAY" || order.paymentMethod === "VIETQR") &&
    order.paymentStatus === "PENDING" && order.orderStatus !== "CANCELLED");
}

export function storefrontOrderQueryOptions(id: string) {
  return queryOptions({
    queryKey: ["order", id],
    queryFn: async ({ signal }): Promise<StorefrontOrderDetails | null> => {
      const response = await fetch(`/api/orders/${encodeURIComponent(id)}`, { cache: "no-store", signal });
      if (response.status === 404) return null;
      if (response.status === 401) throw new OrderSignInRequired("Sign in to load this order");
      if (!response.ok) throw new Error("Failed to load order details");
      return response.json();
    },
    retry: (failureCount, error) => !(error instanceof OrderSignInRequired) && failureCount < 3,
    staleTime: 30_000,
    refetchOnWindowFocus: ({ state }) => {
      const order = state.data?.order;
      if (state.error instanceof OrderSignInRequired || isPendingVietQrOrder(order)) return false;
      return order?.orderStatus === "PENDING" || order?.orderStatus === "PROCESSING" || order?.orderStatus === "SHIPPED";
    },
    refetchInterval: ({ state }) => !(state.error instanceof OrderSignInRequired) && isPendingVietQrOrder(state.data?.order) ? 10_000 : false,
  });
}

export function useStorefrontOrder(id: string) {
  const query = useQuery(storefrontOrderQueryOptions(id));
  const { refetch } = query;
  const pending = !(query.error instanceof OrderSignInRequired) && isPendingVietQrOrder(query.data?.order);

  useEffect(() => {
    if (!pending) return;

    function refresh() {
      void refetch({ cancelRefetch: false });
    }
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") refresh();
    }

    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [pending, refetch]);

  return query;
}
