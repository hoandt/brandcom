import { handleBalanceHookWebhook } from "@/lib/casso-balance-webhook-handler";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handleBalanceHookWebhook(request, "TRANSACTIONS");
}
