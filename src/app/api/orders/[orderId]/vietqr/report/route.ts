import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { isTransferReportTableMissing, reportVietQrTransfer } from "@/lib/vietqr-transfer-reports";

function failure(status: number) {
  return NextResponse.json({ error: "Transfer report unavailable" }, { status, headers: noStoreHeaders });
}

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return failure(403);

  const session = await auth();
  const email = session?.user?.email;
  if (!email) return failure(401);

  const { orderId } = await params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return failure(404);

  try {
    const result = await reportVietQrTransfer(orderId, email);
    if (result.status !== 200) return failure(result.status);
    return NextResponse.json({ transferReportedAt: result.transferReportedAt }, { headers: noStoreHeaders });
  } catch (error) {
    if (isTransferReportTableMissing(error)) return failure(503);
    console.error("[VIETQR_REPORT] Transfer report could not be recorded", error);
    return failure(500);
  }
}
