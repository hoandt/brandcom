import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getBogoReward, getBogoVariantIds, isBogoBenefit } from "@/lib/voucher/bogo";
import { getPublicOffers } from "@/lib/voucher/public-offers.server";

export async function GET(request: Request, { params }: { params: Promise<{ voucherId: string }> }) {
  const { voucherId } = await params;
  const triggerId = new URL(request.url).searchParams.get("variantId") ?? "";
  const offer = (await getPublicOffers()).find(({ id }) => id === voucherId);
  const benefit = offer?.benefit;
  const reward = getBogoReward(benefit);
  const triggerIds = getBogoVariantIds(benefit);
  if (!offer?.productIds.length || !isBogoBenefit(benefit) || !triggerId ||
      (triggerIds && !triggerIds.includes(triggerId)) ||
      (benefit.type === "reward_percentage" && (!reward || !triggerIds?.length))) {
    return NextResponse.json({ options: [] }, { status: 404 });
  }

  const trigger = await prisma.productVariant.findFirst({
    where: { id: triggerId, isActive: true, stock: { gt: 0 }, productId: { in: offer.productIds }, product: { status: "ACTIVE" } },
    select: { id: true },
  });
  if (!trigger) return NextResponse.json({ options: [] });

  const optionScope = reward
    ? { id: { in: reward.variantIds.filter(id => !triggerIds?.includes(id)) } }
    : { productId: { in: offer.productIds }, ...(triggerIds ? { id: { in: [...triggerIds] } } : {}) };
  const options = await prisma.productVariant.findMany({
    where: {
      ...optionScope,
      isActive: true, stock: { gt: 0 }, product: { status: "ACTIVE" },
    },
    orderBy: [{ product: { name: "asc" } }, { name: "asc" }, { id: "asc" }],
    select: {
      id: true, sku: true, name: true, price: true, imageUrl: true,
      product: { select: { name: true, slug: true, images: { orderBy: { position: "asc" }, take: 1, select: { url: true } } } },
    },
  });
  return NextResponse.json({
    options: options.map(({ id, sku, name, price, imageUrl, product }) => ({
      variantId: id, sku, variantName: name, price: Number(price), quantity: 1,
      productName: product.name, productSlug: product.slug, image: imageUrl || product.images[0]?.url,
    })),
  });
}
