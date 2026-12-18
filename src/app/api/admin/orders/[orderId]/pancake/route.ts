import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { requireAdminApi } from "@/lib/admin-authorization";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { pancakeOrderIdPattern } from "@/lib/pancake-api";
import { getPancakeConfig } from "@/lib/pancake-settings.server";
import { dispatchPancakeAfterResponse, getPancakeOrderQuickActions, pancakeSummary, verifyPancakeOrder } from "@/lib/pancake-orders";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";

const actions = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sync") }),
  z.object({ action: z.literal("verify"), pancakeOrderId: z.string().trim().regex(pancakeOrderIdPattern).optional() }),
]);

function response(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: noStoreHeaders });
}

export async function GET(_request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const { orderId } = await params;
  try {
    const job = await prisma.pancakeOrderSync.findUnique({ where: { orderId } });
    const config = await getPancakeConfig(job?.shopId);
    const quickActions = await getPancakeOrderQuickActions(orderId, job, config);
    return response(pancakeSummary(job, config, quickActions));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      return response(pancakeSummary(null, null));
    }
    return response({ error: "Could not load Pancake sync status." }, 503);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const action = actions.safeParse(await request.json().catch(() => null));
  if (!action.success) return response({ error: "Invalid sync request." }, 400);
  const { orderId } = await params;

  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { orderNumber: true, orderStatus: true, shippingFee: true, discount: true, pancakeSync: true },
    });
    if (!order || order.orderStatus === DELETED_ORDER_STATUS) return response({ error: "Order not found." }, 404);
    const job = order.pancakeSync;
    const config = await getPancakeConfig(job?.shopId);
    if (!config) return response({ error: job ? "Reconnect this order’s Pancake shop in Integrations." : "Connect a default Pancake shop in Integrations." }, 503);

    if (action.data.action === "verify") {
      if (!job || job.status !== "VERIFY") return response({ error: "This order does not need verification." }, 409);
      const result = await verifyPancakeOrder(job, order, config, { remoteId: action.data.pancakeOrderId });
      if (result === "LINKED") dispatchPancakeAfterResponse([orderId]);
      return response({ result });
    }
    if (job?.status === "VERIFY") return response({ error: "Check Pancake before attempting another sync." }, 409);
    if (order.orderStatus === "CANCELLED" && !job?.pancakeOrderId) {
      return response({ error: "A cancelled order can only be synced if it is already linked." }, 409);
    }
    if (job) {
      await prisma.pancakeOrderSync.updateMany({
        where: { orderId, shopId: config.shopId, status: { in: ["FAILED", "SKIPPED", "SYNCED"] } },
        data: { status: "PENDING", errorCode: null, revision: { increment: 1 } },
      });
    } else {
      await prisma.pancakeOrderSync.createMany({ data: [{ orderId, shopId: config.shopId }], skipDuplicates: true });
    }
    dispatchPancakeAfterResponse([orderId]);
    return response({ result: "QUEUED" }, 202);
  } catch {
    return response({ error: "Pancake sync is temporarily unavailable." }, 503);
  }
}
