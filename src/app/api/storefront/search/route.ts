import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { storefrontSearchMaxLength, storefrontSearchMinLength, type StorefrontSearchResult } from "@/lib/storefront-search";

const productSelect = { id: true, name: true, slug: true } as const;
const variantSelect = { id: true, name: true, sku: true, stock: true, product: { select: productSelect } } as const;
const visibleVariant = { isActive: true, product: { status: "ACTIVE" as const } };
const limit = 8;

export async function GET(request: Request) {
  const term = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  const headers = noStoreHeaders;

  if (term.length > storefrontSearchMaxLength || term.includes("\0")) {
    return NextResponse.json({ error: "Invalid search term" }, { status: 400, headers });
  }
  if (term.length < storefrontSearchMinLength) return NextResponse.json({ results: [] }, { headers });

  // Prisma uses PostgreSQL LIKE patterns for case-insensitive matching. Treat SKU punctuation literally.
  const literal = term.replace(/[\\%_]/g, "\\$&");
  try {
    const [exact, variants, products] = await Promise.all([
      prisma.productVariant.findFirst({
        where: { ...visibleVariant, sku: { equals: literal, mode: "insensitive" } },
        select: variantSelect,
        orderBy: { sku: "asc" },
      }),
      prisma.productVariant.findMany({
        where: { ...visibleVariant, sku: { contains: literal, mode: "insensitive" } },
        select: variantSelect,
        orderBy: { sku: "asc" },
        take: limit,
      }),
      prisma.product.findMany({
        where: { status: "ACTIVE", variants: { some: { isActive: true } }, name: { contains: literal, mode: "insensitive" } },
        select: productSelect,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: limit,
      }),
    ]);
    const matches = exact ? [exact, ...variants.filter(({ id }) => id !== exact.id)] : variants;
    const matchedProducts = new Set(matches.map(({ product }) => product.id));
    const results: StorefrontSearchResult[] = matches.map(({ product, id, name, sku, stock }) => ({
      ...product,
      variant: { id, name, sku, inStock: stock > 0 },
    }));
    results.push(...products.filter(({ id }) => !matchedProducts.has(id)));

    return NextResponse.json({ results: results.slice(0, limit) }, { headers });
  } catch (error) {
    console.error("[STOREFRONT_SEARCH]", error);
    return NextResponse.json({ error: "Unable to search products" }, { status: 500, headers });
  }
}
