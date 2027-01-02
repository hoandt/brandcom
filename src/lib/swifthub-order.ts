import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { swiftHubStore } from "@/lib/swifthub-affiliate";

export const swiftHubOrderNumber = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
const clickIdV4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const wholeVnd = z.number().int().nonnegative().safe();
const originalLines = z.array(z.object({
  sku: z.string().trim().min(1).max(100),
  productName: z.string().trim().min(1).max(200),
  quantity: z.number().int().min(1).max(1_000_000),
  lineTotalVnd: wholeVnd,
}).strict()).min(1).max(100);

export function swiftHubClickId(cookie: string | null) {
  const prefix = `sh_click_${swiftHubStore}=`;
  const matches = cookie?.split(/;\s*/).filter(value => value.startsWith(prefix));
  if (matches?.length !== 1) return null;
  const id = matches[0].slice(prefix.length);
  return clickIdV4.test(id) ? id.toLowerCase() : null;
}

type SourceLine = { sku: string; productName: string; quantity: number; price: number | Prisma.Decimal };

export function swiftHubMerchandise(items: SourceLine[], subtotal: Prisma.Decimal, merchandiseDiscount: Prisma.Decimal) {
  if (!items.length || items.length > 100 || merchandiseDiscount.isNegative() || merchandiseDiscount.gt(subtotal)) return null;
  const amounts = items.map(line => new Prisma.Decimal(line.price).mul(line.quantity));
  const sum = amounts.reduce((total, amount) => total.plus(amount), new Prisma.Decimal(0));
  if (sum.isNegative() || sum.minus(subtotal).abs().gt("0.001")) return null;
  const net = subtotal.minus(merchandiseDiscount).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
  if (!Number.isSafeInteger(net.toNumber())) return null;

  // Split the original merchandise discount proportionally. Cumulative rounding preserves every dong.
  let running = new Prisma.Decimal(0);
  let allocated = 0;
  const lines = items.map(({ sku, productName, quantity }, index) => {
    running = running.plus(amounts[index]);
    const next = sum.isZero() ? 0 : net.mul(running).div(sum).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toNumber();
    const lineTotalVnd = next - allocated;
    allocated = next;
    return { sku, productName, quantity, lineTotalVnd };
  });
  const result = originalLines.safeParse(lines);
  return result.success && allocated === net.toNumber() ? result.data : null;
}

export function swiftHubOrderDetails(order: {
  orderNumber: string; createdAt: Date; orderStatus: string; paymentStatus: string;
  swiftHubAttribution: { affiliateClickId: string; revision: number; items: Prisma.JsonValue; cancelledVnd: bigint; returnedVnd: bigint };
}) {
  const { affiliateClickId, revision } = order.swiftHubAttribution;
  const lines = originalLines.safeParse(order.swiftHubAttribution.items);
  if (!lines.success || !clickIdV4.test(affiliateClickId) || revision < 1) return null;
  const gross = lines.data.reduce((sum, item) => sum + item.lineTotalVnd, 0);
  if (!Number.isSafeInteger(gross)) return null;
  const cancelledVnd = Number(order.swiftHubAttribution.cancelledVnd);
  const returnedVnd = Number(order.swiftHubAttribution.returnedVnd);
  if (![cancelledVnd, returnedVnd].every(value => Number.isSafeInteger(value) && value >= 0)) return null;
  const net = gross - cancelledVnd - returnedVnd;
  if (net < 0) return null;
  let status: "PLACED" | "DELIVERED" | "CANCELLED" | "PARTIAL_RETURN" | "RETURNED";
  if (returnedVnd > 0) status = net > 0 ? "PARTIAL_RETURN" : "RETURNED";
  else if (["CANCELLED", "DELETED"].includes(order.orderStatus) && cancelledVnd === gross) status = "CANCELLED";
  else if (net <= 0 || !["PAID", "PENDING"].includes(order.paymentStatus)) return null;
  else if (["DELIVERED", "COMPLETED"].includes(order.orderStatus)) status = "DELIVERED";
  else if (["PENDING", "PROCESSING", "SHIPPED"].includes(order.orderStatus)) status = "PLACED";
  else return null;
  return { orderId: order.orderNumber, affiliateClickId, placedAt: order.createdAt.toISOString(), revision,
    status, totalVnd: net, cancelledVnd, returnedVnd, items: lines.data };
}
