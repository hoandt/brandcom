import assert from "node:assert/strict";
import { test } from "node:test";
import { getBogoDiscount } from "../src/lib/voucher/bogo";

const now = Date.parse("2026-12-03T04:00:00Z");
const offer = {
  benefit: { scope: "bogo", type: "cheapest_free" },
  minimumCartSubtotal: null,
  endsAt: "2026-12-03T05:00:00Z",
  eligibleVariantIds: ["higher", "lower"],
};
const higher = { variantId: "higher", price: 159000, quantity: 1 };
const lower = { variantId: "lower", price: 119000, quantity: 1 };
const excluded = { variantId: "excluded", price: 99000, quantity: 1 };

test("only the lower-priced eligible unit in the pair is free", () => {
  assert.equal(getBogoDiscount([offer], [higher, lower, excluded], 377000, now), 119000);
  assert.equal(getBogoDiscount([offer], [higher, excluded], 258000, now), 0);
});

test("quantities can create repeated pairs across lines and within one SKU", () => {
  assert.equal(getBogoDiscount([offer], [{ ...higher, quantity: 3 }, lower], 596000, now), 278000);
  assert.equal(getBogoDiscount([offer], [{ ...higher, quantity: 2 }], 318000, now), 159000);
});

test("a SKU-scoped campaign excludes other variants of the same product", () => {
  const scopedOffer = {
    ...offer,
    eligibleVariantIds: ["higher", "lower", "excluded"],
    benefit: { ...offer.benefit, variantIds: ["higher", "lower"] },
  };
  assert.equal(getBogoDiscount([scopedOffer], [higher, lower, excluded], 377000, now), 119000);
  assert.equal(getBogoDiscount([scopedOffer], [higher, excluded], 258000, now), 0);
  assert.equal(getBogoDiscount([{ ...scopedOffer, benefit: { ...offer.benefit, variantIds: [] } }], [higher, lower], 278000, now), 0);
});

test("one qualifying SKU unlocks one selected reward at the configured percentage", () => {
  const reward = {
    ...offer,
    benefit: {
      scope: "bogo", type: "reward_percentage", value: 50,
      variantIds: ["higher"], rewardVariantIds: ["lower", "excluded"],
    },
    eligibleVariantIds: ["higher"],
    eligibleRewardVariantIds: ["lower", "excluded"],
  };
  assert.equal(getBogoDiscount([reward], [higher, lower, excluded], 377000, now), 59500);
  assert.equal(getBogoDiscount([reward], [higher, { ...lower, quantity: 3 }], 516000, now), 59500);
  assert.equal(getBogoDiscount([reward], [{ ...higher, quantity: 2 }, lower, excluded], 536000, now), 109000);
  assert.equal(getBogoDiscount([reward], [lower, excluded], 218000, now), 0);
  assert.equal(getBogoDiscount([reward], [higher], 159000, now), 0);
  assert.equal(getBogoDiscount([{ ...reward, eligibleRewardVariantIds: [] }], [higher, lower], 278000, now), 0);
  assert.equal(getBogoDiscount([reward, offer], [higher, lower], 278000, now), 119000);

  const free = { ...reward, benefit: { ...reward.benefit, value: 100 } };
  assert.equal(getBogoDiscount([free], [higher, lower], 278000, now), 119000);
  assert.equal(getBogoDiscount([{ ...free, minimumCartSubtotal: 300000 }], [higher, lower], 278000, now), 0);
});

test("expired or ineligible campaigns do not apply and overlapping BOGO offers do not stack", () => {
  const items = [higher, lower];
  assert.equal(getBogoDiscount([offer], items, 278000, Date.parse(offer.endsAt)), 0);
  assert.equal(getBogoDiscount([{ ...offer, minimumCartSubtotal: 300000 }], items, 278000, now), 0);
  assert.equal(getBogoDiscount([offer, offer], items, 278000, now), 119000);
});
