import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getUpgradeOffer,
  getVariantOffers,
  parseVariantAttributes,
} from "../src/app/[locale]/(store)/products/[slug]/cro-product-offer";
import { getReelPackSavings, getReelVariantOptions } from "../src/lib/reel-variants";

test("parseVariantAttributes splits combined bundle, color, and cup size names", () => {
  assert.deepEqual(parseVariantAttributes("2 Cặp Da / Cup A"), {
    color: "Da",
    size: "Cup A",
    pairCount: 2,
    unparsed: false,
  });
  assert.deepEqual(parseVariantAttributes("1 Cặp Đen / Cup B"), {
    color: "Đen",
    size: "Cup B",
    pairCount: 1,
    unparsed: false,
  });
  assert.deepEqual(parseVariantAttributes("1 Cặp Da / A"), {
    color: "Da",
    size: "A",
    pairCount: 1,
    unparsed: false,
  });
  assert.deepEqual(parseVariantAttributes("S / 2 cặp"), {
    color: null,
    size: "S",
    pairCount: 2,
    unparsed: false,
  });
  assert.deepEqual(parseVariantAttributes("Da / Cup A"), {
    color: "Da",
    size: "Cup A",
    pairCount: null,
    unparsed: false,
  });
  assert.deepEqual(parseVariantAttributes("Combo 3 cặp"), {
    color: null,
    size: null,
    pairCount: 3,
    unparsed: false,
  });
  assert.equal(parseVariantAttributes("Phiên bản đặc biệt").unparsed, true);
});

test("getVariantOffers splits 8 combined color/size/pair variants and computes savings per (color, size)", () => {
  const variants = [
    { id: "v1", name: "2 Cặp Da / Cup A", price: 259000, stock: 10 },
    { id: "v2", name: "1 Cặp Da / Cup A", price: 159000, stock: 10 },
    { id: "v3", name: "1 Cặp Da / Cup B", price: 159000, stock: 10 },
    { id: "v4", name: "1 Cặp Đen / Cup A", price: 169000, stock: 10 },
    { id: "v5", name: "1 Cặp Đen / Cup B", price: 169000, stock: 10 },
    { id: "v6", name: "2 Cặp Da / Cup B", price: 259000, stock: 10 },
    { id: "v7", name: "2 Cặp Đen / Cup A", price: 279000, stock: 10 },
    { id: "v8", name: "2 Cặp Đen / Cup B", price: 279000, stock: 10 },
  ];

  const offers = getVariantOffers(variants);
  assert.equal(offers.length, 8);
  assert.deepEqual(offers.slice(0, 4).map((o) => o.pairCount), [1, 1, 1, 1]);
  assert.deepEqual(offers.slice(4).map((o) => o.pairCount), [2, 2, 2, 2]);

  const twoDaA = offers.find((o) => o.id === "v1")!;
  assert.equal(twoDaA.color, "Da");
  assert.equal(twoDaA.size, "Cup A");
  assert.equal(twoDaA.referencePrice, 318000);
  assert.equal(twoDaA.savings, 59000);

  const twoDenA = offers.find((o) => o.id === "v7")!;
  assert.equal(twoDenA.referencePrice, 338000);
  assert.equal(twoDenA.savings, 59000);

  const oneDenB = offers.find((o) => o.id === "v5")!;
  const upgrade = getUpgradeOffer(offers, oneDenB, () => 0);
  assert.equal(upgrade?.id, "v8");
});

test("getVariantOffers falls back cleanly for unstructured variant names", () => {
  const offers = getVariantOffers([
    { id: "a", name: "Thông hơi", price: 119000, stock: 5 },
    { id: "b", name: "Trơn", price: 119000, stock: 5 },
  ]);
  assert.equal(offers[0].color, null);
  assert.equal(offers[0].size, null);
  assert.equal(offers[0].pairCount, null);
});

test("canonicalizes catalog whitespace/casing edge cases and powers Reels multi-axis picker", () => {
  const colorVariants = getVariantOffers([
    { id: "c1", name: "Màu da", price: 99000, stock: 9 },
    { id: "c2", name: "Màu  trong", price: 99000, stock: 9 },
  ]);
  assert.deepEqual(colorVariants.map((v) => v.color), ["Da", "Trong"]);

  const reelVariants = [
    { id: "r1", name: " 2 Cặp Da / Cup A", sku: "A", price: 259000, stock: 10, imageUrl: null },
    { id: "r2", name: "1 Cặp Da / Cup A", sku: "B", price: 165000, stock: 10, imageUrl: null },
    { id: "r3", name: "1 Cặp Đen / Cup B", sku: "C", price: 165000, stock: 10, imageUrl: null },
    { id: "r4", name: "2 cặp Đen / Cup B", sku: "D", price: 259000, stock: 10, imageUrl: null },
    { id: "r5", name: "1 Cặp Da / Cup B", sku: "E", price: 165000, stock: 10, imageUrl: null },
    { id: "r6", name: " 2 Cặp Da / Cup B", sku: "F", price: 259000, stock: 10, imageUrl: null },
    { id: "r7", name: "1 Cặp Đen / Cup A", sku: "G", price: 165000, stock: 10, imageUrl: null },
    { id: "r8", name: "2 cặp Đen / Cup A", sku: "H", price: 259000, stock: 10, imageUrl: null },
  ];

  const reelParsed = getReelVariantOptions(reelVariants);
  assert.deepEqual(reelParsed.groups, [
    { kind: "tone", values: ["Da", "Đen"] },
    { kind: "size", values: ["Cup A", "Cup B"] },
    { kind: "pack", values: ["1 cặp", "2 cặp"] },
  ]);

  const twoPairDaA = reelParsed.variants.find((v) => v.id === "r1")!;
  const savings = getReelPackSavings(twoPairDaA, 2, reelParsed.variants);
  assert.deepEqual(savings, { percent: 22, amount: 71000, referenceCount: 1 });
});

test("Reels uses the same matching single-pair price for both bundle discounts", () => {
  const { variants } = getReelVariantOptions([
    { id: "m-single", name: "M / 1 cặp", sku: "M1", price: 135000, stock: 10, imageUrl: null },
    { id: "m-two", name: "M / 2 cặp", sku: "M2", price: 199000, stock: 10, imageUrl: null },
    { id: "m-three", name: "M / 3 cặp", sku: "M3", price: 259000, stock: 10, imageUrl: null },
    { id: "s-single", name: "S / 1 cặp", sku: "S1", price: 99000, stock: 10, imageUrl: null },
  ]);
  const [single, two, three, otherSize] = variants;

  assert.deepEqual(getReelPackSavings(two, 1, variants), { percent: 26, amount: 71000, referenceCount: 1 });
  assert.deepEqual(getReelPackSavings(three, 1, variants), { percent: 36, amount: 146000, referenceCount: 1 });
  assert.deepEqual(getReelPackSavings(three, 1, [{ ...single, stock: 0 }, two, otherSize]), {
    percent: 13, amount: 39500, referenceCount: 2,
  });
  assert.equal(getReelPackSavings(three, 1, [otherSize]), undefined);
});
