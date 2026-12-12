import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/admin-access";
import { prisma } from "@/lib/prisma";
import { allocateInventory, deductRecordedInventory, restoreOrderInventory } from "@/lib/inventory";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { dispatchPancakeAfterResponse, queuePancakeOrders } from "@/lib/pancake-orders";
import { dispatchOrderWebhooksAfterResponse, enqueueOrderWebhooks } from "@/lib/order-webhooks";
import { getStoreSettings } from "@/lib/store-settings";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  try {
    const session = await auth();
    if (!isAdminEmail(session?.user?.email)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: session?.user ? 403 : 401 });
    }

    const { orderId } = await params;
    const [order, settings] = await Promise.all([
      prisma.order.findUnique({
        where: { id: orderId, orderStatus: { not: DELETED_ORDER_STATUS } },
        select: {
          id: true, orderNumber: true, createdAt: true,
          customerName: true, customerPhone: true, customerEmail: true,
          address: true, ward: true, district: true, province: true,
          paymentMethod: true, paymentStatus: true, orderStatus: true,
          subtotal: true, shippingFee: true, discount: true, totalAmount: true,
          items: { select: { id: true, productName: true, variantName: true, sku: true, price: true, quantity: true } },
        },
      }),
      getStoreSettings(),
    ]);
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    const { storeName, legalName, supportEmail, supportPhone, currency } = settings;
    return NextResponse.json({ order, storeSettings: { storeName, legalName, supportEmail, supportPhone, currency } }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[ADMIN_ORDER] Failed to load order details", error);
    return NextResponse.json({ error: "Failed to load order details" }, { status: 500 });
  }
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const session = await auth();
    if (!isAdminEmail(session?.user?.email)) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: session?.user ? 403 : 401 });
    }
    const { orderId } = await params;
    const body = await req.json();

    const { orderStatus, paymentStatus } = body;
    if (orderStatus === DELETED_ORDER_STATUS) {
      return NextResponse.json({ success: false, message: "Use the bulk delete action to delete orders." }, { status: 400 });
    }

    const { order, webhookEventIds } = await prisma.$transaction(async (tx) => {
      // Fetch current order state including items
      const existingOrder = await tx.order.findUnique({
        where: { id: orderId, orderStatus: { not: DELETED_ORDER_STATUS } },
        include: { items: { include: { allocations: true } } }
      });

      if (!existingOrder) {
        throw new Error("Order not found");
      }

      // Check transition to CANCELLED (restores stock)
      if (orderStatus === "CANCELLED" && existingOrder.orderStatus !== "CANCELLED") {
        await restoreOrderInventory(tx, existingOrder.items);
      }

      // Check transition FROM CANCELLED back to active (deducts stock again)
      if (existingOrder.orderStatus === "CANCELLED" && orderStatus && orderStatus !== "CANCELLED") {
        for (const item of existingOrder.items) {
          if (item.allocations.length > 0) {
            await deductRecordedInventory(tx, item.variantId, item.allocations.map((allocation) => ({ warehouseId: allocation.warehouseId, quantity: allocation.quantity })));
          } else {
            const allocations = await allocateInventory(tx, item.variantId, item.quantity);
            await tx.orderItemInventoryAllocation.createMany({
              data: allocations.map((allocation) => ({ ...allocation, orderItemId: item.id })),
            });
          }
        }
      }

      const updatedOrder = await tx.order.update({
        where: { id: orderId },
        data: {
          orderStatus: orderStatus || undefined,
          paymentStatus: paymentStatus || undefined,
        }
      });

      if (existingOrder.orderStatus !== updatedOrder.orderStatus || existingOrder.paymentStatus !== updatedOrder.paymentStatus) {
        await queuePancakeOrders(tx, [updatedOrder.id]);
      }
      const webhookEventIds = await enqueueOrderWebhooks(tx, updatedOrder, { previous: existingOrder });
      return { order: updatedOrder, webhookEventIds };
    }, { isolationLevel: "Serializable" });

    dispatchOrderWebhooksAfterResponse(webhookEventIds);
    dispatchPancakeAfterResponse([order.id]);
    return NextResponse.json({ success: true, order });
  } catch (error: unknown) {
    console.error("Order Status Update Error:", error);
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Failed to update order" },
      { status: 400 }
    );
  }
}
