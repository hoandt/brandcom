import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import type { ReelPurchase, ReelPurchaseDetails, ReelPurchaseProduct } from "@/lib/reels";
import { getReelSizeGuide } from "@/lib/reel-variants";
import { getCachedRelatedProducts } from "@/lib/related-products.server";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/lib/store-settings";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { storefrontProductCache } from "@/lib/storefront-product-cache";

const purchaseProduct = {
  name: true,
  slug: true,
  images: { select: { url: true }, orderBy: { position: "asc" }, take: 1 },
  variants: {
    where: { isActive: true },
    select: { id: true, name: true, sku: true, price: true, stock: true, imageUrl: true },
    orderBy: [{ price: "asc" }, { name: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.ProductSelect;

function serialize(product: {
  name: string;
  slug: string;
  images: { url: string }[];
  variants: (Omit<ReelPurchaseProduct["variants"][number], "price"> & { price: { toString: () => string } })[];
}): ReelPurchaseProduct {
  return {
    name: product.name,
    slug: product.slug,
    image: product.images[0]?.url,
    variants: product.variants.map((variant) => ({ ...variant, price: Number(variant.price) })),
  };
}

function getPurchaseSource(slug: string) {
  return storefrontProductCache(["reel-purchase-source", slug], 30, async () => {
    const record = await prisma.product.findUnique({
      where: { slug, status: "ACTIVE" },
      select: { ...purchaseProduct, id: true, overview: true, description: true, categories: { where: { isActive: true }, select: { id: true } } },
    });
    if (!record) return null;
    const product = serialize(record);
    return {
      id: record.id,
      categoryIds: record.categories.map(({ id }) => id),
      product,
      sizeGuide: getReelSizeGuide([record.overview, record.description], product.variants),
    };
  });
}

function getPurchaseRating(slug: string) {
  return storefrontProductCache(["reel-purchase-rating", slug], 30, async () => {
    const reviews = await prisma.productReview.aggregate({
      where: { product: { slug, status: "ACTIVE" }, status: "APPROVED" },
      _avg: { rating: true },
      _count: { rating: true },
    });
    return reviews._avg.rating === null ? null : { average: reviews._avg.rating, total: reviews._count.rating };
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[\p{L}\p{N}_-]{1,180}$/u.test(slug)) return NextResponse.json({ error: "Invalid product" }, { status: 400 });
  const part = new URL(request.url).searchParams.get("part");

  try {
    const [source, settings, rating] = await Promise.all([
      getPurchaseSource(slug),
      getStoreSettings(),
      part === "suggestion" ? null : getPurchaseRating(slug),
    ]);
    if (!source) return NextResponse.json({ error: "Product not found" }, { status: 404 });

    const details: ReelPurchaseDetails = {
      product: source.product,
      rating,
      currency: settings.currency,
      sizeGuide: source.sizeGuide,
    };
    if (part === "product") return NextResponse.json(details, { headers: noStoreHeaders });

    const related = await getCachedRelatedProducts(source.id, source.categoryIds, settings.productCacheSeconds)
      .catch((error: unknown) => {
        if (part === "suggestion") throw error;
        console.error("[REEL_RELATED_PRODUCTS]", error);
        return [];
      });
    const first = related[0];
    if (part === "suggestion") {
      return NextResponse.json({ suggestion: first ? serialize(first) : null }, { headers: noStoreHeaders });
    }

    const current = first ? await prisma.product.findUnique({
      where: { id: first.id, status: "ACTIVE" },
      select: purchaseProduct,
    }) : null;
    const suggestion = current?.variants.some(({ stock }) => stock > 0) ? serialize(current) : null;
    return NextResponse.json({ ...details, suggestion } satisfies ReelPurchase, { headers: noStoreHeaders });
  } catch (error) {
    console.error("[REEL_PURCHASE]", error);
    return NextResponse.json({ error: "Unable to load product" }, { status: 500 });
  }
}
