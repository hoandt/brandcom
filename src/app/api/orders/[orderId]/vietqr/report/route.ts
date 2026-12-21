import { NextResponse } from "next/server";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { getStorefrontCustomer } from "@/lib/storefront-order-access";
import { isTransferReportTableMissing, reportVietQrTransfer } from "@/lib/vietqr-transfer-reports";

function failure(status: number) {
  return NextResponse.json({ error: "Transfer report unavailable" }, { status, headers: noStoreHeaders });
}

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return failure(403);

  try {
    const customer = await getStorefrontCustomer();
    if (!customer) return failure(401);

    const { orderId } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return failure(404);

    const result = await reportVietQrTransfer(orderId, customer);
    if (result.status !== 200) return failure(result.status);
    return NextResponse.json({ transferReportedAt: result.transferReportedAt }, { headers: noStoreHeaders });
  } catch (error) {
    if (isTransferReportTableMissing(error)) return failure(503);
    console.error("[VIETQR_REPORT] Transfer report could not be recorded", error);
    return failure(500);
  }
}
