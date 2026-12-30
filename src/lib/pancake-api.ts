import type { PancakeWarehouseRouting } from "@/lib/pancake-settings";

export function environmentPancakeConfig(): PancakeConfig | null {
  const shopId = Number(process.env.PANCAKE_SHOP_ID);
  const apiKey = process.env.PANCAKE_API_KEY?.trim();
  return Number.isInteger(shopId) && shopId > 0 && shopId <= 2147483647 && apiKey ? { shopId, apiKey } : null;
}

export type PancakeConfig = { shopId: number; apiKey: string; warehouseRouting?: PancakeWarehouseRouting };

export const pancakeOrderIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export type PancakeErrorCode =
  | "CREATE_UNCERTAIN" | "NOT_FOUND" | "REFERENCE_MISMATCH" | "REQUEST_REJECTED"
  | "AMBIGUOUS_MATCH" | "SEARCH_INCOMPLETE" | "ORDER_ALREADY_LINKED" | "ORDER_TOTAL_MISMATCH" | "PAYMENT_MISMATCH"
  | "UNAVAILABLE" | "UNSUPPORTED_CURRENCY" | "UNSUPPORTED_STATUS" | "INVALID_ORDER"
  | "INVALID_AMOUNT" | "INVALID_ITEMS" | "ITEM_TOTAL_MISMATCH"
  | "RESPONSE_MISMATCH" | "ORDER_MISSING" | "ORDER_CLOSED" | "WAREHOUSE_UNMAPPED" | "WAREHOUSE_SPLIT";

export class PancakeError extends Error {
  constructor(readonly code: PancakeErrorCode) { super(code); }
}

export async function fetchPancake(
  config: PancakeConfig,
  path: string,
  { method = "GET", data, query = {}, signal }: {
    method?: "GET" | "POST" | "PUT";
    data?: object;
    query?: Record<string, string>;
    signal?: AbortSignal;
  } = {},
): Promise<unknown> {
  const url = new URL(`https://pos.pages.fm/api/v1/shops/${config.shopId}${path}`);
  url.search = new URLSearchParams({ ...query, api_key: config.apiKey }).toString();
  let response: Response;
  try {
    response = await fetch(url, {
      method, headers: { Accept: "application/json", ...(data && { "Content-Type": "application/json" }) },
      ...(method !== "GET" && data && { body: JSON.stringify(data) }), cache: "no-store", redirect: "error",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(7_000)]) : AbortSignal.timeout(7_000),
    });
  } catch {
    throw new PancakeError("UNAVAILABLE");
  }
  if (!response.ok) {
    if (response.status === 404) throw new PancakeError("NOT_FOUND");
    if (response.status >= 500 || [408, 409, 429].includes(response.status)) throw new PancakeError("UNAVAILABLE");
    throw new PancakeError("REQUEST_REJECTED");
  }
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === "object" && "success" in body && body.success === false) {
    throw new PancakeError("REQUEST_REJECTED");
  }
  return body;
}
