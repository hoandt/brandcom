export const DELETED_ORDER_STATUS = "DELETED";
export const BULK_DELETE_ORDER_STATUSES = ["PROCESSING", "CANCELLED"] as const;
export const ADMIN_ORDERS_PAGE_SIZE = 25;
export const ADMIN_ORDER_STATUSES = ["ALL", "PENDING", "PROCESSING", "SHIPPED", "DELIVERED", "COMPLETED", "CANCELLED"] as const;
export const ADMIN_PAYMENT_STATUSES = ["ALL", "PENDING", "PAID", "REFUNDED"] as const;

export function canBulkDeleteOrder(status: string) {
  return BULK_DELETE_ORDER_STATUSES.some((eligible) => eligible === status);
}

export type AdminOrdersPage = {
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
    createdAt: string;
  }[];
  currency: string;
  nextCursor: string | null;
};
