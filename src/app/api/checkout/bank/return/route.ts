import { after, NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { bankAppReturnCookie, bankAppReturnPath, resolveBankAppReturn } from "@/lib/vietqr-checkout-navigation";

export const runtime = "nodejs";

export function GET(request: NextRequest) {
  const createdAt = new Date();
  const { location, destination, outcome, orderId } = resolveBankAppReturn(request.cookies.get(bankAppReturnCookie)?.value);
  const response = new NextResponse(null, { status: 303, headers: { ...noStoreHeaders, Location: location } });
  response.cookies.set(bankAppReturnCookie, "", {
    path: bankAppReturnPath, maxAge: 0, sameSite: "lax", secure: true,
  });

  try {
    after(async () => {
      try {
        const order = orderId ? await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, orderNumber: true } }) : null;
        await prisma.bankAppReturnLog.create({
          data: { createdAt, destination, outcome, orderId: order?.id, orderNumber: order?.orderNumber },
        });
      } catch {
        console.error("[BANK_APP_RETURN] Failed to record redirect");
      }
    });
  } catch {
    console.error("[BANK_APP_RETURN] Failed to schedule redirect log");
  }
  return response;
}
