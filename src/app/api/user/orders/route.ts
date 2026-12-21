import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders as headers } from "@/lib/storefront-cache";
import { getStorefrontCustomer, storefrontOrderWhere } from "@/lib/storefront-order-access";

export async function GET(req: Request) {
  try {
    const customer = await getStorefrontCustomer();
    if (!customer) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
    }

    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") || "all";

    const baseWhere = storefrontOrderWhere(customer);

    // Fetch orders
    const orders = await prisma.order.findMany({
      where: { ...baseWhere, ...(status !== "all" && { orderStatus: status.toUpperCase() }) },
      include: {
        items: true
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    // Fetch variants to get product images and slug
    const variantIds = Array.from(new Set(orders.flatMap(order => order.items.map(item => item.variantId))));
    const variants = await prisma.productVariant.findMany({
      where: { id: { in: variantIds } },
      include: {
        product: {
          include: {
            images: true
          }
        }
      }
    });

    // Map variants to an object
    const variantMap = Object.fromEntries(variants.map(v => [v.id, v]));

    // Fetch counts for all statuses
    const countsData = await prisma.order.groupBy({
      by: ['orderStatus'],
      where: baseWhere,
      _count: {
        id: true,
      },
    });

    const counts: Record<string, number> = {
      all: 0,
      pending: 0,
      processing: 0,
      completed: 0,
      cancelled: 0,
    };

    countsData.forEach(item => {
      const status = item.orderStatus.toLowerCase();
      if (counts[status] !== undefined) {
        counts[status] = item._count.id;
      }
      counts.all += item._count.id;
    });

    return NextResponse.json({ orders, variantMap, counts }, { headers });
  } catch (error) {
    console.error("Error fetching orders:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500, headers });
  }
}
