import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { CartDiscovery, CartDiscoveryProduct } from "@/lib/cart-discovery";
import { prisma } from "@/lib/prisma";
import { RELATED_PRODUCTS_LIMIT } from "@/lib/related-products";
import { getRelatedProducts } from "@/lib/related-products.server";
import { getBestBogoDiscount, getBogoReward, getBogoVariantIds, isBogoBenefit } from "@/lib/voucher/bogo";
import { getBogoCartEligibility } from "@/lib/voucher/product-scope.server";
import { getPublicOffers } from "@/lib/voucher/public-offers.server";

const requestSchema = z.object({
  items: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().positive() })),
});
const available = { isActive: true, stock: { gt: 0 } };
const catalogSelect = {
  id: true, name: true, slug: true,
  images: { orderBy: { position: "asc" }, take: 1, select: { url: true } },
  variants: {
    where: available, orderBy: [{ price: "asc" }, { name: "asc" }],
    select: { id: true, name: true, sku: true, price: true, imageUrl: true },
  },
} satisfies Prisma.ProductSelect;
type CatalogProduct = Prisma.ProductGetPayload<{ select: typeof catalogSelect }>;

function displayProduct(product: CatalogProduct): CartDiscoveryProduct {
  return {
    id: product.id, name: product.name, slug: product.slug,
    image: product.images[0]?.url || product.variants[0]?.imageUrl || undefined,
    variants: product.variants.map(({ price, ...variant }) => ({ ...variant, price: Number(price) })),
  };
}

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid cart" }, { status: 400 });

  try {
    const quantity = new Map<string, number>();
    for (const item of parsed.data.items) {
      quantity.set(item.variantId, (quantity.get(item.variantId) ?? 0) + item.quantity);
    }
    const [cartVariants, offers] = await Promise.all([
      quantity.size ? prisma.productVariant.findMany({
        where: { id: { in: [...quantity.keys()] }, isActive: true, product: { status: "ACTIVE" } },
        select: {
          id: true, productId: true, price: true, stock: true, isActive: true,
          product: { select: { status: true, categories: { select: { id: true } } } },
        },
      }) : [],
      quantity.size ? getPublicOffers() : [],
    ]);
    const response: CartDiscovery = { suggested: [] };

    const cartIds = new Set(cartVariants.map(({ productId }) => productId));
    const latest = [...quantity.keys()].reverse()
      .map(id => cartVariants.find(variant => variant.id === id)).find(Boolean);
    if (!latest) return NextResponse.json(response);
    const triggerVariants = cartVariants.filter(variant => variant.stock >= (quantity.get(variant.id) ?? 0));
    const applicable = offers.filter(offer => isBogoBenefit(offer.benefit) &&
      getBogoCartEligibility(offer.productIds, triggerVariants, offer.benefit).eligibleVariantIds.length > 0);

    const [companionProducts, candidates] = await Promise.all([
      getRelatedProducts(latest.productId, latest.product.categories.map(({ id }) => id), [...cartIds]),
      applicable.length ? prisma.productVariant.findMany({
        where: {
          ...available, product: { status: "ACTIVE" },
          OR: applicable.map(offer => {
            const reward = getBogoReward(offer.benefit);
            if (reward) return { id: { in: reward.variantIds } };
            const ids = getBogoVariantIds(offer.benefit);
            return { productId: { in: offer.productIds }, ...(ids ? { id: { in: [...ids] } } : {}) };
          }),
        },
        select: { id: true, price: true, productId: true, stock: true, isActive: true, product: { select: { status: true } } },
        orderBy: [{ price: "asc" }, { id: "asc" }],
      }) : [],
    ]);
    const pricingOffers = applicable.map(offer => ({
      ...offer,
      ...getBogoCartEligibility(offer.productIds, [...triggerVariants, ...candidates], offer.benefit),
    }));
    const lines = triggerVariants.map(variant => ({
      variantId: variant.id, price: Number(variant.price), quantity: quantity.get(variant.id) ?? 0,
    }));
    const subtotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
    const baseline = getBestBogoDiscount(pricingOffers, lines, subtotal).discount;
    const matches = candidates.flatMap(candidate => {
      if (candidate.stock <= (quantity.get(candidate.id) ?? 0)) return [];
      const price = Number(candidate.price);
      const { discount, offer } = getBestBogoDiscount(pricingOffers, [
        ...lines, { variantId: candidate.id, quantity: 1, price },
      ], subtotal + price);
      return offer && discount > baseline ? [{ candidate, offer, savings: discount - baseline }] : [];
    }).sort((first, second) => second.savings - first.savings);
    const newProducts = matches.filter(({ candidate }) => !cartIds.has(candidate.productId));
    const promotions = new Map<string, (typeof matches)[number]>();
    for (const match of newProducts.length ? newProducts : matches) {
      if (!promotions.has(match.candidate.productId)) promotions.set(match.candidate.productId, match);
      if (promotions.size === RELATED_PRODUCTS_LIMIT) break;
    }
    const promoted = promotions.size ? await prisma.product.findMany({
      where: { id: { in: [...promotions.keys()] }, status: "ACTIVE" }, select: catalogSelect,
    }) : [];
    const promotedById = new Map(promoted.map(product => [product.id, product]));
    for (const [id, { candidate, offer, savings }] of promotions) {
      const product = promotedById.get(id);
      if (!product) continue;
      const variants = product.variants.filter(variant => variant.id === candidate.id);
      if (!variants.length) continue;
      response.suggested.push({
        ...displayProduct({ ...product, variants }),
        promotion: {
          offerId: offer.id,
          savings: Math.min(savings, Number(variants[0].price)),
          percentage: getBogoReward(offer.benefit)?.percentage,
        },
      });
    }
    const shown = new Set(response.suggested.map(({ id }) => id));
    response.suggested.push(...companionProducts.filter(({ id }) => !shown.has(id))
      .slice(0, RELATED_PRODUCTS_LIMIT - response.suggested.length).map(displayProduct));
    return NextResponse.json(response);
  } catch (error) {
    console.error("[CART_RECOMMENDATIONS]", error);
    return NextResponse.json({ error: "Could not load recommendations" }, { status: 500 });
  }
}
