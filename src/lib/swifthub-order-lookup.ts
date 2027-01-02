import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { DEFAULT_TENANT_ID } from "@/lib/store-settings";
import { matchesTokenDigest, presentedTokenDigest } from "@/lib/swifthub-order-token";
import { swiftHubOrderDetails, swiftHubOrderNumber } from "@/lib/swifthub-order";

const headers = { ...noStoreHeaders, Vary: "Authorization, Cookie" };
const unauthorized = () => NextResponse.json({ error: "UNAUTHORIZED" }, {
  status: 401, headers: { ...headers, "WWW-Authenticate": 'Bearer realm="SwiftHub", scope="orders:read"' },
});

export async function lookupSwiftHubOrder(authorization: string, orderNumber: string) {
  const digest = presentedTokenDigest(authorization);
  if (!digest) return unauthorized();
  try {
    return await prisma.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '2200ms'`;
      const credential = await tx.swiftHubOrderCredential.findUnique({
        where: { tenantId: DEFAULT_TENANT_ID }, select: { digest: true },
      });
      if (!matchesTokenDigest(digest, credential?.digest)) return unauthorized();
      if (!swiftHubOrderNumber.test(orderNumber)) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404, headers });
      const order = await tx.order.findUnique({
        where: { orderNumber },
        select: { orderNumber: true, createdAt: true, orderStatus: true, paymentStatus: true,
          swiftHubAttribution: { select: { affiliateClickId: true, items: true, revision: true, cancelledVnd: true, returnedVnd: true } } },
      });
      if (!order?.swiftHubAttribution) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404, headers });
      const details = swiftHubOrderDetails({ ...order, swiftHubAttribution: order.swiftHubAttribution });
      const body = details && JSON.stringify(details);
      if (!body || Buffer.byteLength(body) > 65_536) return NextResponse.json({ error: "UNSUPPORTED_ORDER" }, { status: 422, headers });
      return new Response(body, { headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
    }, { isolationLevel: "RepeatableRead", maxWait: 700, timeout: 3000 });
  } catch {
    return NextResponse.json({ error: "LOOKUP_UNAVAILABLE" }, { status: 503, headers });
  }
}
