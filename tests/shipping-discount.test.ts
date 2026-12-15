import assert from "node:assert/strict";
import test from "node:test";
import {
  getAutomaticShippingBenefit,
  getAutomaticShippingDiscount,
  isAutomaticShippingBenefit,
} from "../src/lib/voucher/shipping-discount";

const EVERGREEN_ENDS_AT = "2099-12-31T16:59:59.000Z";
const NOW = new Date("2026-12-15T10:00:00.000Z").getTime();

test("getAutomaticShippingBenefit auto-applies shipping benefits unless explicitly disabled", () => {
  assert.equal(
    isAutomaticShippingBenefit({ scope: "shipping", type: "free_shipping", isAutomatic: true }),
    true,
  );
  assert.equal(
    isAutomaticShippingBenefit({ scope: "shipping", type: "free_shipping" }),
    true,
  );
  assert.equal(
    isAutomaticShippingBenefit({ scope: "shipping", type: "free_shipping", isAutomatic: false }),
    false,
  );
  assert.equal(
    isAutomaticShippingBenefit({ scope: "payment", type: "fixed_amount", value: 10000, isAutomatic: true }),
    false,
  );
  assert.deepEqual(
    getAutomaticShippingBenefit(JSON.stringify({ scope: "shipping", type: "fixed_amount", value: 15000, isAutomatic: true })),
    { scope: "shipping", type: "fixed_amount", value: 15000, isAutomatic: true },
  );
});

test("getAutomaticShippingDiscount applies free shipping at or above 99,000 VND and skips below", () => {
  const offers = [
    {
      id: "auto-free-99k",
      code: "FREESHIP99K",
      benefit: { scope: "shipping", type: "free_shipping", isAutomatic: true, canCombine: true },
      minimumCartSubtotal: 99000,
      endsAt: EVERGREEN_ENDS_AT,
    },
  ];

  assert.equal(
    getAutomaticShippingDiscount(offers, { subtotal: 95000, shippingFee: 20000, now: NOW }).discount,
    0,
  );
  assert.equal(
    getAutomaticShippingDiscount(offers, { subtotal: 98999, shippingFee: 20000, now: NOW }).discount,
    0,
  );
  const atThreshold = getAutomaticShippingDiscount(offers, { subtotal: 99000, shippingFee: 20000, now: NOW });
  assert.equal(atThreshold.discount, 20000);
  assert.equal(atThreshold.offer?.code, "FREESHIP99K");

  const aboveThreshold = getAutomaticShippingDiscount(offers, { subtotal: 135000, shippingFee: 25000, now: NOW });
  assert.equal(aboveThreshold.discount, 25000);
  assert.equal(aboveThreshold.benefit?.type, "free_shipping");
});

test("getAutomaticShippingDiscount ignores manual, expired, or zero-fee cases and picks highest discount", () => {
  const offers = [
    {
      id: "manual-free",
      code: "MANUALFREE",
      benefit: { scope: "shipping", type: "free_shipping", isAutomatic: false },
      minimumCartSubtotal: 0,
      endsAt: EVERGREEN_ENDS_AT,
    },
    {
      id: "expired-auto",
      code: "EXPIREDFREE",
      benefit: { scope: "shipping", type: "free_shipping", isAutomatic: true },
      minimumCartSubtotal: 0,
      endsAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "auto-fixed-15k",
      code: "SHIP15K",
      benefit: { scope: "shipping", type: "fixed_amount", value: 15000, isAutomatic: true },
      minimumCartSubtotal: 50000,
      endsAt: EVERGREEN_ENDS_AT,
    },
    {
      id: "auto-free-99k",
      code: "FREESHIP99K",
      benefit: { scope: "shipping", type: "free_shipping", isAutomatic: true },
      minimumCartSubtotal: 99000,
      endsAt: EVERGREEN_ENDS_AT,
    },
  ];

  // Below 99k: picks 15k shipping discount, ignores manual & expired
  const lowCart = getAutomaticShippingDiscount(offers, { subtotal: 75000, shippingFee: 20000, now: NOW });
  assert.equal(lowCart.discount, 15000);
  assert.equal(lowCart.offer?.code, "SHIP15K");

  // At/above 99k: picks full free shipping (20k > 15k)
  const highCart = getAutomaticShippingDiscount(offers, { subtotal: 135000, shippingFee: 20000, now: NOW });
  assert.equal(highCart.discount, 20000);
  assert.equal(highCart.offer?.code, "FREESHIP99K");

  // Zero shipping fee: no discount needed
  assert.equal(
    getAutomaticShippingDiscount(offers, { subtotal: 135000, shippingFee: 0, now: NOW }).discount,
    0,
  );
});
