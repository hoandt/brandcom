import type { Prisma } from "@/generated/prisma/client";
import { getVietQrOrderRecipient } from "@/lib/vietqr";

const resumeWindowMs = 30 * 60_000;

type CheckoutDetails = Pick<Prisma.OrderUncheckedCreateInput,
  "orderNumber" | "customerName" | "customerPhone" | "customerEmail" | "address" | "province" | "district" | "ward" |
  "shippingCarrier" | "subtotal" | "shippingFee" | "shippingDiscount" | "discount" | "totalAmount" | "paymentMethod"
> & {
  userId: string;
  shippingParams: Prisma.InputJsonObject;
  vietQrPayment: { bankBin: string; accountNumber: string };
};

type CheckoutItem = { variantId: string; quantity: number; price: Prisma.Decimal | number };

function itemKeys(items: CheckoutItem[]) {
  return items.map(({ variantId, quantity, price }) => JSON.stringify([variantId, quantity, Number(price)])).sort();
}

export async function resumePendingVietQrCheckout(
  tx: Prisma.TransactionClient,
  checkout: CheckoutDetails,
  items: CheckoutItem[],
) {
  // Different checkout keys for this buyer must see the same inventory reservation.
  const lockKey = `vietqr-checkout:${checkout.userId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

  const candidates = await tx.order.findMany({
    where: {
      userId: checkout.userId,
      createdAt: { gte: new Date(Date.now() - resumeWindowMs) },
      orderStatus: "PROCESSING",
      paymentStatus: "PENDING",
      paymentMethod: checkout.paymentMethod,
      customerName: checkout.customerName,
      customerPhone: checkout.customerPhone,
      customerEmail: checkout.customerEmail ?? null,
      address: checkout.address,
      province: checkout.province ?? null,
      district: checkout.district ?? null,
      ward: checkout.ward ?? null,
      shippingCarrier: checkout.shippingCarrier ?? null,
      shippingParams: { equals: checkout.shippingParams },
      subtotal: checkout.subtotal,
      shippingFee: checkout.shippingFee,
      shippingDiscount: checkout.shippingDiscount,
      discount: checkout.discount,
      totalAmount: checkout.totalAmount,
      voucherCode: null,
      AND: [
        { vietQrPayment: { path: ["bankBin"], equals: checkout.vietQrPayment.bankBin } },
        { vietQrPayment: { path: ["accountNumber"], equals: checkout.vietQrPayment.accountNumber } },
      ],
    },
    select: {
      id: true, orderNumber: true, vietQrPayment: true,
      items: { select: { variantId: true, quantity: true, price: true } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const expectedItems = itemKeys(items);
  const match = candidates.find((order) => {
    if (!getVietQrOrderRecipient(order)) return false;
    const keys = itemKeys(order.items);
    return keys.length === expectedItems.length && keys.every((key, index) => key === expectedItems[index]);
  });
  if (!match) return null;

  // Keep the same order if its payment clears while this checkout waits on the row lock.
  const [resumable] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Order" WHERE id = ${match.id} AND "orderStatus" = 'PROCESSING'
      AND "paymentStatus" IN ('PENDING', 'PAID') FOR UPDATE
  `;
  if (!resumable) return null;

  await tx.vietQrCheckoutAttempt.create({ data: { reference: checkout.orderNumber, orderId: match.id } });
  return { id: match.id, orderNumber: match.orderNumber };
}
