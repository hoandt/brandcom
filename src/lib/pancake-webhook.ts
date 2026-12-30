import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { pancakeOrderIdPattern } from "@/lib/pancake-api";

export const pancakeWebhookSecretHeader = "X-Pancake-Webhook-Secret";
const shopsSchema = z.record(z.string().regex(/^[1-9]\d*$/), z.object({
  secret: z.string().trim().min(1),
  swiftHubHeaders: z.record(z.string()).optional(),
}));

export function getPancakeWebhookShops() {
  const shops = shopsSchema.parse(JSON.parse(process.env.PANCAKE_WEBHOOK_SHOPS || "{}"));
  const secrets = new Set<string>();
  for (const [id, shop] of Object.entries(shops)) {
    if (Number(id) > 2147483647 || secrets.has(shop.secret)) throw new Error("Invalid Pancake webhook configuration");
    secrets.add(shop.secret);
  }
  return shops;
}

export function authenticatePancakeWebhook(headers: Headers) {
  const shops = Object.entries(getPancakeWebhookShops());
  if (!shops.length) return { error: "NOT_CONFIGURED", status: 503 } as const;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  const supplied = hash(headers.get(pancakeWebhookSecretHeader) ?? "");
  const match = shops.find(([, shop]) => timingSafeEqual(hash(shop.secret), supplied));
  return match ? { shopId: Number(match[0]) } : { error: "UNAUTHORIZED", status: 401 } as const;
}

const orderId = z.union([z.number().int().safe().nonnegative(), z.string().regex(pancakeOrderIdPattern)]).transform(String);
const updateTime = z.string().datetime({ offset: true, local: true })
  .transform(value => /(?:Z|[+-]\d\d:?\d\d)$/i.test(value) ? value : value + "Z")
  .pipe(z.coerce.date()).transform(value => value.toISOString());
const trackingCode = z.string().trim().min(1).refine(value => !value.includes("\0")).nullish().catch(null);
export const pancakeWebhookOrder = z.object({
  id: orderId,
  system_id: orderId.nullish(),
  shop_id: z.union([z.number().int().positive(), z.string().regex(/^[1-9]\d*$/)]).pipe(z.coerce.number().max(2147483647)),
  custom_id: z.string().max(256).refine(value => !value.includes("\0")).nullish(),
  status: z.number().int(),
  updated_at: updateTime.nullish(),
  is_removed: z.boolean().nullish(),
  partner: z.object({ extend_code: trackingCode, order_number_vtp: trackingCode }).nullish().catch(null),
});
export type PancakeWebhookOrder = z.infer<typeof pancakeWebhookOrder>;

export function pancakeTrackingCode(order: PancakeWebhookOrder) {
  return order.partner?.extend_code ?? order.partner?.order_number_vtp ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parsePancakeWebhook(raw: Uint8Array, shopId: number) {
  const payload: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  if (!isRecord(payload)) throw new Error("Invalid webhook object");
  const isOrderType = payload.type === "orders" || payload.type === "order";
  // POS documents a flat Order. Some integrations explicitly wrap a typed order in data.
  const data = isOrderType && isRecord(payload.data) ? payload.data : payload;
  const record = isOrderType && isRecord(data.record) ? data.record : data;
  if ([payload.shop_id, record.shop_id].some(id => id != null && String(id) !== String(shopId))) {
    return { shopMismatch: true } as const;
  }
  if (payload.test === true || (payload.type != null && !isOrderType)) return { order: null };
  const parsed = pancakeWebhookOrder.safeParse({ ...record, shop_id: record.shop_id ?? payload.shop_id });
  return { order: parsed.success ? parsed.data : null };
}

export function nextPancakeOrderStatus(current: string, order: PancakeWebhookOrder) {
  if (order.is_removed) return null;
  const unshipped = current === "PROCESSING" || current === "PENDING";
  if (unshipped && (order.status === 2 || (order.status === 9 && pancakeTrackingCode(order)))) return "SHIPPED";
  if ((unshipped || current === "SHIPPED") && [3, 16].includes(order.status)) return "DELIVERED";
  if (unshipped && order.status === 6) return "CANCELLED";
  return null;
}
