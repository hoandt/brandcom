import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

export default async function ProductsPage({ params, searchParams }: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ variantId?: string | string[] }>;
}) {
  const { locale } = await params;
  const { variantId } = await searchParams;
  if (typeof variantId === "string" && variantId) {
    const variant = await prisma.productVariant.findUnique({
      where: { id: variantId, product: { status: "ACTIVE" } },
      select: { product: { select: { slug: true } } },
    });
    if (variant) redirect(`/${locale}/products/${encodeURIComponent(variant.product.slug)}#top`);
  }
  redirect(`/${locale}/collections/all`);
}
