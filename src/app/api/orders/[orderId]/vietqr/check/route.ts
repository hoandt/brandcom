import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { dispatchCassoPayments, reconcileCassoOrderPayment } from "@/lib/casso-order-reconciliation";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { dispatchOrderWebhooksAfterResponse } from "@/lib/order-webhooks";
import { dispatchPancakeAfterResponse } from "@/lib/pancake-orders";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { isVietQrPaymentMethod } from "@/lib/vietqr";
import { reconcileSavedBankEmail } from "@/lib/vietqr-email-reconciliation";

const failure = (status: number) => NextResponse.json({ error: "Payment check unavailable" }, { status, headers: noStoreHeaders });
const respond = (paymentStatus: "PENDING" | "PAID") => NextResponse.json({ paymentStatus }, { headers: noStoreHeaders });

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return failure(403);
  const email = (await auth())?.user?.email;
  if (!email) return failure(401);

  const { orderId } = await params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return failure(404);
  const where = {
    id: orderId,
    orderStatus: { not: DELETED_ORDER_STATUS },
    OR: [{ user: { is: { email } } }, { customerEmail: email }],
  };

  try {
    const order = await prisma.order.findUnique({ where });
    if (!order) return failure(404);
    if (!isVietQrPaymentMethod(order.paymentMethod) || order.orderStatus === "CANCELLED") return failure(409);
    if (order.paymentStatus === "PAID") return respond("PAID");
    if (order.paymentStatus !== "PENDING") return failure(409);

    let checkFailed = false;
    const bankEmail = await reconcileSavedBankEmail(order).catch(() => {
      checkFailed = true;
      console.error("[VIETQR_CHECK] Could not reconcile the saved bank email");
      return null;
    });
    if (bankEmail) {
      dispatchOrderWebhooksAfterResponse(bankEmail.webhookEventIds ?? []);
      if (bankEmail.code === "PAID") dispatchPancakeAfterResponse([order.id]);
      return respond("PAID");
    }

    const casso = await reconcileCassoOrderPayment(order).catch(() => {
      checkFailed = true;
      console.error("[VIETQR_CHECK] Could not reconcile the saved Casso statement");
      return null;
    });
    if (casso) {
      dispatchCassoPayments([casso]);
      return respond("PAID");
    }

    const current = await prisma.order.findUnique({ where, select: { paymentStatus: true, orderStatus: true, paymentMethod: true } });
    if (!current) return failure(404);
    if (!isVietQrPaymentMethod(current.paymentMethod) || current.orderStatus === "CANCELLED") return failure(409);
    if (current.paymentStatus === "PAID") return respond("PAID");
    if (current.paymentStatus !== "PENDING") return failure(409);
    return checkFailed ? failure(503) : respond("PENDING");
  } catch {
    console.error("[VIETQR_CHECK] Payment check failed");
    return failure(500);
  }
}
