import { z } from "zod";
import { fetchPancake, PancakeError, type PancakeConfig } from "@/lib/pancake-api";

export const PANCAKE_CATALOG_PAGE_SIZE = 20;

export type PancakeCatalogVariant = {
  id: string;
  productId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  locked: boolean;
};

export type AuriaMappingVariant = {
  id: string;
  sku: string;
  name: string;
  productName: string;
  mapping: { id: string; productName: string; variantName: string | null; sku: string | null } | null;
};

const remoteVariant = z.object({
  id: z.string().min(1).max(128),
  product_id: z.string().min(1).max(128),
  display_id: z.string().nullish(),
  custom_id: z.string().nullish(),
  is_locked: z.boolean().optional(),
  fields: z.array(z.object({ name: z.string().nullish(), value: z.string().nullish() })).nullish(),
  product: z.object({ name: z.string().min(1) }),
});

export async function getPancakeCatalog(
  config: PancakeConfig, query: {
    page?: number; search?: string; variationId?: string; pageSize?: number; strict?: boolean; signal?: AbortSignal;
  },
) {
  const pageSize = query.pageSize ?? PANCAKE_CATALOG_PAGE_SIZE;
  const body = await fetchPancake(config, "/products/variations", {
    signal: query.signal,
    query: {
      page_number: String(query.page ?? 1), page_size: String(pageSize),
      ...(query.search && { search: query.search }),
      ...(query.variationId && { "variation_ids[]": query.variationId }),
    },
  });
  const result = z.object({
    data: z.array(z.unknown()),
    page_number: z.number().int().positive().optional(),
    page_size: z.number().int().positive().optional(),
    total_entries: z.number().int().nonnegative().optional(),
    total_pages: z.number().int().nonnegative().optional(),
  }).safeParse(body);
  if (!result.success) throw new PancakeError("RESPONSE_MISMATCH");

  const variants: PancakeCatalogVariant[] = [];
  for (const item of result.data.data) {
    const parsed = remoteVariant.safeParse(item);
    if (!parsed.success) {
      if (query.strict) throw new PancakeError("RESPONSE_MISMATCH");
      continue;
    }
    const row = parsed.data;
    const optionLabels = row.fields?.flatMap(({ name, value }) => value ? [name ? `${name} ${value}` : value] : []);
    variants.push({
      id: row.id, productId: row.product_id, productName: row.product.name,
      variantName: optionLabels?.join(" · ") || null, sku: row.display_id?.trim() || row.custom_id?.trim() || null,
      locked: row.is_locked ?? false,
    });
  }
  if (!variants.length && result.data.data.length) throw new PancakeError("RESPONSE_MISMATCH");

  return {
    variants,
    reportedPage: result.data.page_number,
    totalVariants: result.data.total_entries,
    totalPages: result.data.total_pages,
    hasNext: result.data.total_pages !== undefined
      ? (query.page ?? 1) < result.data.total_pages
      : result.data.data.length >= (result.data.page_size ?? pageSize),
  };
}
