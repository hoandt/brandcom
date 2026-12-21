import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getStorefrontCustomer, storefrontOrderWhere } from "@/lib/storefront-order-access";
import { generateVietQrPng, generateVietQrSvg, getVietQrOrderPayment, isVietQrPaymentMethod } from "@/lib/vietqr";

export const runtime = "nodejs";

const failure = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const customer = await getStorefrontCustomer();
  if (!customer) return failure("Unauthorized", 401);

  const { orderId } = await params;
  const order = await prisma.order.findUnique({
    where: { ...storefrontOrderWhere(customer), id: orderId },
    select: {
      orderNumber: true,
      totalAmount: true,
      paymentMethod: true,
      paymentStatus: true,
      orderStatus: true,
      vietQrPayment: true,
    },
  });

  if (!order) return failure("Order not found", 404);
  if (
    !isVietQrPaymentMethod(order.paymentMethod) ||
    order.paymentStatus !== "PENDING" ||
    order.orderStatus === "CANCELLED"
  ) {
    return failure("Order is not eligible for VietQR payment", 409);
  }

  const payment = getVietQrOrderPayment(order);
  if (!payment) return failure("VietQR is unavailable", 503);

  try {
    const searchParams = new URL(request.url).searchParams;
    const format = searchParams.get("format") === "svg" ? "svg" : "png";
    const disposition = searchParams.get("download") === "1" ? "attachment" : "inline";
    const generate = format === "svg" ? generateVietQrSvg : generateVietQrPng;
    const qr = await generate({
      config: payment.recipient,
      transferContent: payment.recipient.transferContent,
      amount: payment.amount,
    });

    return new Response(new Uint8Array(qr), {
      status: 200,
      headers: {
        "Content-Type": format === "svg" ? "image/svg+xml" : "image/png",
        "Content-Length": String(qr.byteLength),
        "Cache-Control": "private, no-store",
        "Content-Disposition": `${disposition}; filename="vietqr-${order.orderNumber.replace(/[^A-Za-z0-9_-]/g, "")}.${format}"`,
        "X-Content-Type-Options": "nosniff",
        ...(format === "svg" && { "Content-Security-Policy": "default-src 'none'; sandbox" }),
      },
    });
  } catch (error) {
    console.error("[VIETQR_IMAGE] Failed to generate payment QR", error);
    return failure("Unable to generate VietQR", 500);
  }
}
