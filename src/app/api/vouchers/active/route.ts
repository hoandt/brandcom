import { NextResponse } from "next/server";
import { publicCacheHeaders } from "@/lib/storefront-cache";
import { isBogoBenefit } from "@/lib/voucher/bogo";
import { getPublicOffers } from "@/lib/voucher/public-offers.server";
import { getBogoCartEligibility, getCartProductIds, getOfferCartVariants } from "@/lib/voucher/product-scope.server";

/** Active storewide offers, a product's offers, or offers for the variants in a cart. */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const productId = searchParams.get("productId");
    const cartVariantIds = searchParams.getAll("cartVariantId");
    const storewide = searchParams.get("storewide") === "1";
    const active = await getPublicOffers();
    const needsCartScope = !productId && !storewide && cartVariantIds.length > 0 && active.some((offer) => offer.productIds.length);
    const variants = needsCartScope && active.some((offer) => isBogoBenefit(offer.benefit))
      ? await getOfferCartVariants(cartVariantIds) : undefined;
    const productIds = productId ? new Set([productId])
      : variants ? new Set(variants.map(({ productId }) => productId))
      : needsCartScope ? await getCartProductIds(cartVariantIds) : undefined;

    const vouchers = active
      .filter((offer) => !offer.productIds.length || (!storewide && (!productIds || offer.productIds.some((id) => productIds.has(id)))))
      .flatMap((offer) => {
        if (!isBogoBenefit(offer.benefit)) return [offer];
        if (!offer.productIds.length) return [];
        if (!variants) return [offer];
        const eligibility = getBogoCartEligibility(offer.productIds, variants, offer.benefit);
        return eligibility.eligibleVariantIds.length ? [{ ...offer, ...eligibility }] : [];
      });

    return NextResponse.json({ vouchers }, { headers: publicCacheHeaders(10) });
  } catch (error) {
    console.error("Error fetching active vouchers:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
