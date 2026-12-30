import type { Prisma } from "@/generated/prisma/client";
import { restoreOrderInventory } from "@/lib/inventory";
import { enqueueOrderWebhooks } from "@/lib/order-webhooks";
import { nextPancakeOrderStatus, pancakeTrackingCode, type PancakeWebhookOrder } from "@/lib/pancake-webhook";

export async function applyPancakeOrderStatus(tx: Prisma.TransactionClient, snapshot: PancakeWebhookOrder) {
  const ids = snapshot.system_id ? [snapshot.id, snapshot.system_id] : [snapshot.id];
  const links = await tx.pancakeOrderSync.findMany({
    where: {
      shopId: snapshot.shop_id,
      OR: [
        { pancakeOrderId: { in: ids } },
        ...(snapshot.custom_id ? [{ pancakeOrderId: null, order: { orderNumber: snapshot.custom_id } }] : []),
      ],
    },
    select: {
      pancakeOrderId: true, lastWebhookUpdatedAt: true, lastWebhookStatus: true, lastWebhookHasTrackingCode: true,
      order: { select: { id: true, orderNumber: true, orderStatus: true, paymentStatus: true, trackingCode: true } },
    },
    take: 2,
  });
  if (!links.length) return { outcome: "UNLINKED" };
  if (links.length > 1) return { outcome: "AMBIGUOUS_LINK" };
  const [link] = links;
  const { order } = link;
  if (snapshot.custom_id && snapshot.custom_id !== order.orderNumber) return { outcome: "REFERENCE_MISMATCH" };
  // A webhook can arrive before the POS create response commits the verified remote ID.
  if (!link.pancakeOrderId) return { outcome: "AWAITING_LINK", orderId: order.id };

  const updatedAt = snapshot.updated_at ? new Date(snapshot.updated_at) : null;
  const remoteStatus = snapshot.is_removed ? 7 : snapshot.status;
  if (link.lastWebhookUpdatedAt && (!updatedAt || updatedAt < link.lastWebhookUpdatedAt)) {
    return { outcome: "STALE", orderId: order.id };
  }
  const trackingCode = pancakeTrackingCode(snapshot);
  // POS can attach the waybill without advancing the order timestamp or changing status 9.
  const gainedTracking = remoteStatus === 9 && trackingCode !== null && !link.lastWebhookHasTrackingCode;
  if (updatedAt?.getTime() === link.lastWebhookUpdatedAt?.getTime() && remoteStatus === link.lastWebhookStatus && !gainedTracking) {
    return { outcome: "NO_CHANGE", orderId: order.id };
  }
  const next = nextPancakeOrderStatus(order.orderStatus, snapshot);
  await tx.pancakeOrderSync.update({
    where: { orderId: order.id },
    data: {
      lastWebhookUpdatedAt: updatedAt, lastWebhookStatus: remoteStatus, lastWebhookHasTrackingCode: trackingCode !== null,
      // A future payment sync should preserve the fulfillment state already observed in POS.
      ...(next && { lastOrderStatus: next, revision: { increment: 1 } }),
      ...(next === "CANCELLED" && {
        status: "SYNCED", operation: "CANCEL", lastSyncedAt: new Date(),
        leaseToken: null, leaseUntil: null, errorCode: null,
      }),
    },
  });
  if (!next) return { outcome: "NO_CHANGE", orderId: order.id };

  const updated = await tx.order.update({
    where: { id: order.id },
    data: { orderStatus: next, ...(next === "SHIPPED" && trackingCode && !order.trackingCode?.trim() && { trackingCode }) },
  });
  if (next === "CANCELLED") {
    const items = await tx.orderItem.findMany({ where: { orderId: order.id }, include: { allocations: true } });
    await restoreOrderInventory(tx, items);
  }
  const webhookEventIds = await enqueueOrderWebhooks(tx, updated, { previous: order });
  return { outcome: next, orderId: order.id, webhookEventIds };
}
