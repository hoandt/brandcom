import { getTranslations } from "next-intl/server";
import { NextRequest, NextResponse } from "next/server";
import { getProductSelectionCard, productSelectionCardSelect } from "@/components/storefront/product-selection-data.server";
import { prisma } from "@/lib/prisma";
import { parseRecentProducts, RECENT_PRODUCTS_COOKIE } from "@/lib/recent-products";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { getStoreSettings } from "@/lib/store-settings";
import { getBogoCardVariants } from "@/lib/voucher/public-offers.server";

export async function GET(request: NextRequest) {
  const currentId = request.nextUrl.searchParams.get("current");
  const localeParam = request.nextUrl.searchParams.get("locale");
  const locale = localeParam === "en" || localeParam === "th" ? localeParam : "vi";
  const ids = parseRecentProducts(request.cookies.get(RECENT_PRODUCTS_COOKIE)?.value ?? "")
    .filter(id => id !== currentId);
  if (!ids.length) return NextResponse.json({ products: [] }, { headers: noStoreHeaders });

  try {
    const inStock = { isActive: true, stock: { gt: 0 } };
    const [products, t, settings, bogoVariants] = await Promise.all([
      prisma.product.findMany({
        where: { id: { in: ids }, status: "ACTIVE", variants: { some: inStock } },
        select: {
          ...productSelectionCardSelect,
          variants: { ...productSelectionCardSelect.variants, where: inStock },
        },
      }),
      getTranslations({ locale, namespace: "Homepage.productSelection" }),
      getStoreSettings(),
      getBogoCardVariants(),
    ]);
    const byId = new Map(products.map(product => [product.id, product]));
    const ordered = ids.flatMap(id => {
      const product = byId.get(id);
      return product?.variants.length
        ? [getProductSelectionCard(product, t, { locale, currency: settings.currency, bogoVariants })]
        : [];
    });
    return NextResponse.json({ products: ordered }, { headers: noStoreHeaders });
  } catch (error) {
    console.error("[RECENTLY_VIEWED_PRODUCTS]", error);
    return NextResponse.json({ error: "Could not load recently viewed products" }, { status: 500, headers: noStoreHeaders });
  }
}
