import { Pool } from "pg";
import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { DEFAULT_TENANT_ID } from "@/lib/store-settings";
import { matchesTokenDigest, presentedTokenDigest } from "@/lib/swifthub-order-token";
import { swiftHubOrderDetails, swiftHubOrderNumber } from "@/lib/swifthub-order";

const headers = { ...noStoreHeaders, Vary: "Authorization, Cookie" };
const unauthorized = () => NextResponse.json({ error: "UNAUTHORIZED" }, {
  status: 401, headers: { ...headers, "WWW-Authenticate": 'Bearer realm="SwiftHub", scope="orders:read"' },
});

// A single statement sees the credential, order status and attribution at the same revision.
// Bound connection and query time independently within SwiftHub's five-second request limit.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 4,
  connectionTimeoutMillis: 2200,
  statement_timeout: 1800,
  query_timeout: 2000,
  idleTimeoutMillis: 30_000,
  allowExitOnIdle: true,
});
pool.on("error", () => console.error("SwiftHub order read connection closed"));

type OrderRow = {
  orderNumber: string;
  createdAt: string;
  orderStatus: string;
  paymentStatus: string;
  affiliateClickId: string;
  items: Prisma.JsonValue;
  revision: number;
  cancelledVnd: string;
  returnedVnd: string;
};

const readOrder = `
  SELECT credential.digest, (
    SELECT json_build_object(
      'orderNumber', o."orderNumber", 'createdAt', o."createdAt" AT TIME ZONE 'UTC',
      'orderStatus', o."orderStatus", 'paymentStatus', o."paymentStatus",
      'affiliateClickId', a."affiliateClickId", 'items', a.items, 'revision', a.revision,
      'cancelledVnd', a."cancelledVnd"::text, 'returnedVnd', a."returnedVnd"::text
    )
    FROM "Order" o
    JOIN "SwiftHubOrderAttribution" a ON a."orderId" = o.id
    WHERE credential.digest = $2 AND o."orderNumber" = $3
  ) AS "order"
  FROM "SwiftHubOrderCredential" credential
  WHERE credential."tenantId" = $1
`;

export async function lookupSwiftHubOrder(authorization: string, orderNumber: string) {
  const digest = presentedTokenDigest(authorization);
  if (!digest) return unauthorized();
  try {
    const number = swiftHubOrderNumber.test(orderNumber) ? orderNumber : null;
    const { rows: [row] } = await pool.query<{ digest: string; order: OrderRow | null }>(
      readOrder, [DEFAULT_TENANT_ID, digest.toString("hex"), number],
    );
    if (!matchesTokenDigest(digest, row?.digest)) return unauthorized();
    const order = row.order;
    if (!order) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404, headers });
    const details = swiftHubOrderDetails({
      orderNumber: order.orderNumber, createdAt: new Date(order.createdAt),
      orderStatus: order.orderStatus, paymentStatus: order.paymentStatus,
      swiftHubAttribution: {
        affiliateClickId: order.affiliateClickId, items: order.items, revision: order.revision,
        cancelledVnd: BigInt(order.cancelledVnd), returnedVnd: BigInt(order.returnedVnd),
      },
    });
    const body = details && JSON.stringify(details);
    if (!body || Buffer.byteLength(body) > 65_536) return NextResponse.json({ error: "UNSUPPORTED_ORDER" }, { status: 422, headers });
    return new Response(body, { headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
  } catch {
    return NextResponse.json({ error: "LOOKUP_UNAVAILABLE" }, { status: 503, headers });
  }
}
