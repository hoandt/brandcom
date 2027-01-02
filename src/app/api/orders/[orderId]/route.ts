import { NextResponse } from "next/server";
import { dispatchCassoPayments, reconcileCassoOrderPayment } from "@/lib/casso-order-reconciliation";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders as headers } from "@/lib/storefront-cache";
import { getStorefrontCustomer, storefrontOrderWhere } from "@/lib/storefront-order-access";
import { getVietQrPaymentDetails, isVietQrPaymentMethod } from "@/lib/vietqr";
import { getVietQrTransferReports } from "@/lib/vietqr-transfer-reports";
import { lookupSwiftHubOrder } from "@/lib/swifthub-order-lookup";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const authorization = request.headers.get("authorization");
  if (authorization !== null) return lookupSwiftHubOrder(authorization, (await params).orderId);
  try {
    const customer = await getStorefrontCustomer();
    if (!customer) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
    }

    const { orderId } = await params;

    let order = await prisma.order.findUnique({
      where: { ...storefrontOrderWhere(customer), id: orderId },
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
