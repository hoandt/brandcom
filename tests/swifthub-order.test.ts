import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "../src/generated/prisma/client";
import { swiftHubStore } from "../src/lib/swifthub-affiliate";
import { swiftHubClickId, swiftHubMerchandise, swiftHubOrderDetails } from "../src/lib/swifthub-order";

const exampleClick = "5d404452-1cdf-47dd-8195-39a85f0191b4";
const lines = [{ sku: "LIFT-UP", productName: "Lift-Up Silicone Covers", quantity: 1, lineTotalVnd: 230000 }];
const attribution = { items: lines, affiliateClickId: exampleClick, revision: 1, cancelledVnd: BigInt(0), returnedVnd: BigInt(0) };
const sample = { orderNumber: "DH-123", createdAt: new Date("2026-12-30T10:12:00+07:00"), orderStatus: "PROCESSING", paymentStatus: "PENDING", swiftHubAttribution: attribution };

test("only the selected SwiftHub website's unambiguous v4 click is accepted", () => {
  const cookie = `sh_click_${swiftHubStore}=${exampleClick}`;
  assert.equal(swiftHubClickId(`another=1; ${cookie}`), exampleClick);
  for (const value of [null, "sh_click=" + exampleClick, "sh_click_other=" + exampleClick, cookie + "; " + cookie, cookie.replace("-47dd-", "-17dd-")]) {
    assert.equal(swiftHubClickId(value), null);
  }
});

test("whole-dong original line values sum to the discounted merchandise amount", () => {
  const original = [1, 1, 1].map((price, i) => ({ sku: "SKU-" + i, productName: "Sample", quantity: 1, price }));
  const result = swiftHubMerchandise(original, new Prisma.Decimal(3), new Prisma.Decimal(1));
  assert.deepEqual(result?.map(row => row.lineTotalVnd), [1, 0, 1]);
  assert.equal(swiftHubMerchandise(original, new Prisma.Decimal(6), new Prisma.Decimal(1)), null);
});

test("merchant response preserves the reference, fixed fields and cumulative adjustments", () => {
  const placed = swiftHubOrderDetails(sample);
  assert.deepEqual(placed, { orderId: "DH-123", affiliateClickId: exampleClick, placedAt: "2026-12-30T03:12:00.000Z",
    revision: 1, status: "PLACED", totalVnd: 230000, returnedVnd: 0, cancelledVnd: 0, items: lines });
  for (const [orderStatus, paymentStatus, cancelled, returned, status, total] of [
    ["DELIVERED", "PAID", 0, 0, "DELIVERED", 230000], ["CANCELLED", "PAID", 230000, 0, "CANCELLED", 0],
    ["DELIVERED", "PAID", 0, 50000, "PARTIAL_RETURN", 180000], ["DELIVERED", "REFUNDED", 0, 230000, "RETURNED", 0],
  ] as const) {
    const result = swiftHubOrderDetails({ ...sample, orderStatus, paymentStatus,
      swiftHubAttribution: { ...attribution, revision: 2, cancelledVnd: BigInt(cancelled), returnedVnd: BigInt(returned) } });
    assert.equal(result?.totalVnd, total);
    assert.equal(result.status, status);
    assert.equal(result.revision, 2);
  }
  assert.equal(swiftHubOrderDetails({ ...sample, orderStatus: "PARTIAL_RETURN" }), null);
  assert.equal(swiftHubOrderDetails({ ...sample, swiftHubAttribution: { ...attribution, items: null } }), null);
});
