import type { PancakeSyncStatus } from "@/generated/prisma/enums";

export const DELETED_ORDER_STATUS = "DELETED";
export const BULK_DELETE_ORDER_STATUSES = ["PROCESSING", "CANCELLED"] as const;
export const ADMIN_ORDERS_PAGE_SIZE = 25;
export const ADMIN_ORDER_STATUSES = ["ALL", "PENDING", "PROCESSING", "SHIPPED", "DELIVERED", "COMPLETED", "CANCELLED"] as const;
export const ADMIN_PAYMENT_STATUSES = ["ALL", "PENDING", "PAID", "REFUNDED"] as const;
export const ADMIN_PANCAKE_FILTERS = ["ALL", "SYNCED", "NOT_SYNCED", "FAILED", "PENDING", "VERIFY", "LINKED_REVIEW", "SKIPPED"] as const;
export type AdminPancakeFilter = typeof ADMIN_PANCAKE_FILTERS[number];

export function canBulkDeleteOrder(status: string) {
  return BULK_DELETE_ORDER_STATUSES.some((eligible) => eligible === status);
}

export type AdminPancakeStatus = {
  status: PancakeSyncStatus | "NOT_SYNCED" | "LINKED_REVIEW" | "UNAVAILABLE";
  configured: boolean;
  canSync: boolean;
};

export type AdminOrdersPage = {
  statusCounts: Record<string, number>;
  orders: {
    id: string;
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    totalAmount: string;
    paymentMethod: string;
    paymentStatus: string;
    transferReportedAt?: string | null;
    orderStatus: string;
    pancake: AdminPancakeStatus;
    createdAt: string;
  }[];
  currency: string;
  nextCursor: string | null;
  hasPendingSync: boolean;
};
