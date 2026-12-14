import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { dispatchCassoPayments, reconcileCassoOrderPayment } from "@/lib/casso-order-reconciliation";
import { prisma } from "@/lib/prisma";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { noStoreHeaders as headers } from "@/lib/storefront-cache";
import { getVietQrPaymentDetails, isVietQrPaymentMethod } from "@/lib/vietqr";
import { getVietQrTransferReports } from "@/lib/vietqr-transfer-reports";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
    }

    const { orderId } = await params;

    let order = await prisma.order.findUnique({
      where: {
        id: orderId,
        orderStatus: { not: DELETED_ORDER_STATUS },
        OR: [
          { user: { is: { email: session.user.email } } },
          { customerEmail: session.user.email }
        ]
      },
      include: {
        items: true
      }
    });

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404, headers });
    }

    try {
      const payment = await reconcileCassoOrderPayment(order);
      if (payment) {
        order = { ...order, paymentStatus: payment.paidOrder.paymentStatus, updatedAt: payment.paidOrder.updatedAt };
        dispatchCassoPayments([payment]);
      }
    } catch {
      console.error("[CASSO_RECONCILIATION] Could not check saved Casso transfers for this order");
    }

    // Fetch variants to get product images and slug
    const variantIds = Array.from(new Set(order.items.map(({ variantId }) => variantId)));
    const variants = await prisma.productVariant.findMany({
      where: { id: { in: variantIds } },
      include: {
        product: {
          include: {
            images: true
          }
        }
      }
    });

    // Map variants to an object
    const variantMap = Object.fromEntries(variants.map(v => [v.id, v]));
    const { vietQrPayment, ...customerOrder } = order;
    const isVietQr = isVietQrPaymentMethod(order.paymentMethod);
    const vietQr =
      isVietQr &&
      order.paymentStatus === "PENDING" &&
      order.orderStatus !== "CANCELLED"
        ? getVietQrPaymentDetails({ ...customerOrder, vietQrPayment })
        : null;

    const transferReportedAt = isVietQr ? (await getVietQrTransferReports([order.id])).get(order.id) ?? null : null;
    return NextResponse.json({ order: { ...customerOrder, transferReportedAt }, variantMap, vietQr }, { headers });
  } catch (error) {
    console.error("Error fetching order:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500, headers });
  }
}
