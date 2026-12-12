export const vietQrLogFilters = ["all", "paid", "review", "test"] as const;

export interface VietQrLogEntry {
  id: string;
  source: string;
  payloadHash: string;
  payload: string | null;
  deliveryKey: string | null;
  transactionId: string | null;
  eventId: string | null;
  messageId: string | null;
  bankCode: string | null;
  accountLastFour: string | null;
  bankReceivedAt: string | null;
  orderReference: string | null;
  orderId: string | null;
  orderNumber: string | null;
  amount: string | null;
  expectedAmount: string | null;
  currency: string | null;
  paymentStatus: string | null;
  outcome: string;
  httpStatus: number;
  test: boolean;
  createdAt: string;
}

export interface VietQrLogPage {
  entries: VietQrLogEntry[];
  nextCursor: string | null;
}
