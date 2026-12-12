import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/admin-access";
import { prisma } from "@/lib/prisma";
import { RELATED_PRODUCTS_TYPE, relatedProductsCode } from "@/lib/related-products";
import { getCuratedRelatedIds, relatedProductsSchema } from "@/lib/related-products.server";
import { relatedProductsTag } from "@/lib/storefront-product-cache";

type Context = { params: Promise<{ productId: string }> };

export async function GET(_request: Request, { params }: Context) {
  if (!isAdminEmail((await auth())?.user?.email)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { productId } = await params;
  return NextResponse.json({ productIds: await getCuratedRelatedIds(productId) });
}

export async function PUT(request: Request, { params }: Context) {
  if (!isAdminEmail((await auth())?.user?.email)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { productId } = await params;
  const parsed = relatedProductsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.productIds.includes(productId)) {
    return NextResponse.json({ error: "Invalid related products" }, { status: 400 });
  }

  const { productIds } = parsed.data;
  const code = relatedProductsCode(productId);
  const products = await prisma.product.findMany({
    where: { id: { in: [productId, ...productIds] } },
    select: { id: true, name: true },
  });
  const product = products.find(({ id }) => id === productId);
  if (!product) return NextResponse.json({ error: "Product not found" }, { status: 404 });
  if (products.length !== productIds.length + 1) {
    return NextResponse.json({ error: "One or more selected products no longer exist" }, { status: 400 });
  }

  if (productIds.length) {
    const data = { type: RELATED_PRODUCTS_TYPE, name: product.name, content: { productIds }, isActive: true };
    await prisma.dynamicComponent.upsert({ where: { code }, create: { code, ...data }, update: data });
  } else {
    await prisma.dynamicComponent.deleteMany({ where: { code, type: RELATED_PRODUCTS_TYPE } });
  }
  revalidateTag(relatedProductsTag(productId));
  return NextResponse.json({ productIds });
}
