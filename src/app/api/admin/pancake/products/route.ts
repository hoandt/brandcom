import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { requireAdminApi } from "@/lib/admin-authorization";
import { PancakeError } from "@/lib/pancake-api";
import { getPancakeConfig } from "@/lib/pancake-settings.server";
import { getPancakeCatalog, PANCAKE_CATALOG_PAGE_SIZE, type AuriaMappingVariant } from "@/lib/pancake-catalog";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";

const shopIdSchema = z.number().int().positive().max(2147483647);
const listOptions = z.object({
  shopId: z.coerce.number().pipe(shopIdSchema).optional(),
  source: z.enum(["auria", "pancake"]),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  search: z.string().trim().max(120).default(""),
});
const id = z.string().min(1).max(128);
const mappingInput = z.object({ shopId: shopIdSchema.optional(), auriaVariantId: id, pancakeVariationId: id.nullable() });

function json(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: noStoreHeaders });
}

export async function GET(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = listOptions.safeParse(params);
  if (!parsed.success) return json({ error: "Invalid catalog filters." }, 400);
  const { source, page, search, shopId } = parsed.data;

  try {
    const config = await getPancakeConfig(shopId);
    if (shopId && !config) return json({ error: "This Pancake shop is not connected." }, 409);
    if (source === "pancake") {
      return json(config
        ? { configured: true, ...await getPancakeCatalog(config, { page, search }) }
        : { configured: false, variants: [], hasNext: false });
    }
    const rows = await prisma.productVariant.findMany({
      where: search ? {
        OR: [
          { sku: { contains: search, mode: "insensitive" } },
          { name: { contains: search, mode: "insensitive" } },
          { product: { name: { contains: search, mode: "insensitive" } } },
        ],
      } : undefined,
      orderBy: [{ product: { name: "asc" } }, { name: "asc" }, { id: "asc" }],
      skip: (page - 1) * PANCAKE_CATALOG_PAGE_SIZE,
      take: PANCAKE_CATALOG_PAGE_SIZE + 1,
      select: { id: true, sku: true, name: true, product: { select: { name: true } } },
    });
    const pageRows = rows.slice(0, PANCAKE_CATALOG_PAGE_SIZE);
    const mappings = config && pageRows.length ? await prisma.pancakeVariantMapping.findMany({
      where: { shopId: config.shopId, auriaVariantId: { in: pageRows.map(row => row.id) } },
    }) : [];
    const byVariant = new Map(mappings.map(mapping => [mapping.auriaVariantId, mapping]));
    const variants: AuriaMappingVariant[] = pageRows.map(({ product, ...variant }) => {
      const mapping = byVariant.get(variant.id);
      return {
        ...variant, productName: product.name,
        mapping: mapping ? {
          id: mapping.pancakeVariationId, productName: mapping.pancakeProductName,
          variantName: mapping.pancakeVariantName, sku: mapping.pancakeSku,
        } : null,
      };
    });
    return json({ variants, hasNext: rows.length > PANCAKE_CATALOG_PAGE_SIZE });
  } catch (error) {
    if (error instanceof PancakeError && error.code === "REQUEST_REJECTED") {
      return json({ error: "Pancake rejected the catalog request. Check the shop key and permissions." }, 502);
    }
    return json({ error: `Could not load ${source === "pancake" ? "Pancake" : "Auria"} products.` }, 503);
  }
}

export async function PUT(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const parsed = mappingInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Select valid product variants." }, 400);

  const { auriaVariantId, pancakeVariationId, shopId } = parsed.data;
  try {
    const config = await getPancakeConfig(shopId);
    if (!config) return json({ error: "Connect this Pancake shop in Integrations." }, 409);
    const key = { shopId: config.shopId, auriaVariantId };
    if (pancakeVariationId === null) {
      await prisma.pancakeVariantMapping.deleteMany({ where: key });
      return json({ saved: true });
    }
    const { variants } = await getPancakeCatalog(config, { variationId: pancakeVariationId });
    const variant = variants.find(({ id }) => id === pancakeVariationId);
    if (!variant || variant.locked) return json({ error: "That Pancake variant is unavailable. Refresh the catalog and select another." }, 409);
    const data = {
      pancakeVariationId: variant.id, pancakeProductId: variant.productId, pancakeProductName: variant.productName,
      pancakeVariantName: variant.variantName, pancakeSku: variant.sku,
    };
    await prisma.pancakeVariantMapping.upsert({
      where: { shopId_auriaVariantId: key },
      create: { ...key, ...data }, update: data,
    });
    return json({ saved: true });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return json({ error: "The Auria variant was removed. Refresh the catalog and select another." }, 409);
    }
    return json({ error: "Could not save the mapping. Check the Pancake connection and try again." }, 503);
  }
}
