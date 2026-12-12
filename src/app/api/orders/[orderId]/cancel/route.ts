import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { restoreOrderInventory } from "@/lib/inventory";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { dispatchPancakeAfterResponse, queuePancakeOrders } from "@/lib/pancake-orders";
import { dispatchOrderWebhooksAfterResponse, enqueueOrderWebhooks } from "@/lib/order-webhooks";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    const { orderId } = await params;

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { id: true }
    });

    if (!user) {
      return NextResponse.json({ success: false, message: "User not found" }, { status: 404 });
    }

    // Find the order
    const order = await prisma.order.findUnique({
      where: {
        id: orderId,
        orderStatus: { not: DELETED_ORDER_STATUS },
        // Make sure it belongs to the current user
        userId: user.id
      },
      include: {
        items: true
      }
    });

    if (!order) {
      return NextResponse.json({ success: false, message: "Order not found or unauthorized" }, { status: 404 });
    }

    // Check if order is cancellable
    if (order.orderStatus !== "PENDING" && order.orderStatus !== "PROCESSING") {
      return NextResponse.json({ success: false, message: `Order cannot be cancelled because it is ${order.orderStatus}` }, { status: 400 });
    }

    // Cancel order and restore each item to its originally allocated warehouses.
    const webhookEventIds = await prisma.$transaction(async (tx) => {
      const transactionalOrder = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { items: { include: { allocations: true } } },
      });
      if (transactionalOrder.orderStatus !== "PENDING" && transactionalOrder.orderStatus !== "PROCESSING") {
        throw new Error(`Order cannot be cancelled because it is ${transactionalOrder.orderStatus}`);
      }
      const [updatedOrder] = await tx.order.updateManyAndReturn({
        where: { id: order.id, orderStatus: { in: ["PENDING", "PROCESSING"] } },
        data: { orderStatus: "CANCELLED" },
      });
      if (!updatedOrder) throw new Error("Order status changed. Refresh and try again.");

      await restoreOrderInventory(tx, transactionalOrder.items);
      await queuePancakeOrders(tx, [updatedOrder.id]);
      return enqueueOrderWebhooks(tx, updatedOrder, { previous: transactionalOrder });
    }, { isolationLevel: "Serializable" });

    dispatchOrderWebhooksAfterResponse(webhookEventIds);
    dispatchPancakeAfterResponse([orderId]);
    return NextResponse.json({ success: true, message: "Order cancelled successfully" });
  } catch (error: unknown) {
    console.error("Cancel order error:", error);
    return NextResponse.json({ success: false, message: error instanceof Error ? error.message : "Internal server error" }, { status: 500 });
  }
}
