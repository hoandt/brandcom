export const ORDER_WEBHOOK_SETTINGS_CODE = "order-webhook-settings";

export type OrderWebhookSettings = {
  url: string;
  enabled: boolean;
  hasSecret: boolean;
  source: "admin" | "environment" | "none";
};

export type OrderWebhookTestResult = {
  id: string;
  status: number | null;
  durationMs: number;
  outcome: "delivered" | "httpError" | "networkError" | "invalidDestination";
};
