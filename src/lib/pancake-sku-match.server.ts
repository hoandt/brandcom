import { Prisma } from "@/generated/prisma/client";
import { PancakeError, type PancakeConfig } from "@/lib/pancake-api";
import { getPancakeCatalog, type PancakeCatalogVariant } from "@/lib/pancake-catalog";
import type { SkuMatchProgress, SkuMatchResult, SkuMatchRow } from "@/lib/pancake-sku-match";
import { prisma } from "@/lib/prisma";

const MAX_CATALOG_PAGES = 150;
const CATALOG_PAGE_SIZE = 100;
const MAX_SCAN_MS = 90_000;
type Report = (progress: SkuMatchProgress) => void;

export class SkuMatchError extends Error {}

async function scanCatalog(config: PancakeConfig, report: Report, signal?: AbortSignal) {
  const variants: PancakeCatalogVariant[] = [];
  const seen = new Set<string>();
  let expectedCount: number | undefined;
  let expectedPages: number | undefined;
  const startedAt = Date.now();

  report({ phase: "fetch", pages: 0, variants: 0 });
  for (let page = 1; page <= MAX_CATALOG_PAGES; page++) {
    signal?.throwIfAborted();
    if (Date.now() - startedAt > MAX_SCAN_MS) {
      throw new SkuMatchError("The Pancake catalog scan took too long. No mappings were saved.");
    }
    const result = await getPancakeCatalog(config, { page, pageSize: CATALOG_PAGE_SIZE, strict: true, signal });
    if ((result.reportedPage !== undefined && result.reportedPage !== page) ||
      (expectedCount !== undefined && result.totalVariants !== undefined && expectedCount !== result.totalVariants) ||
      (expectedPages !== undefined && result.totalPages !== undefined && expectedPages !== result.totalPages)) {
      throw new SkuMatchError("The Pancake catalog changed during the scan. Run the match again.");
    }
    expectedCount ??= result.totalVariants;
    expectedPages ??= result.totalPages;
    for (const variant of result.variants) {
      if (seen.has(variant.id)) throw new SkuMatchError("Pancake returned overlapping catalog pages. Run the match again.");
      seen.add(variant.id);
      variants.push(variant);
    }
    report({ phase: "fetch", pages: page, variants: variants.length, totalPages: expectedPages });
    if (result.hasNext) {
      if (!result.variants.length) throw new SkuMatchError("Pancake returned an incomplete catalog. Run the match again.");
      continue;
    }
    if (expectedCount !== undefined && variants.length !== expectedCount) {
      throw new SkuMatchError("Pancake returned an incomplete catalog. Run the match again.");
    }
    return variants;
  }
  throw new SkuMatchError("The Pancake catalog exceeded the scan limit. No mappings were saved.");
}

function normalizeSku(value: string | null) {
  return value?.trim().toLowerCase() || "";
}

export async function matchPancakeSkus(config: PancakeConfig, report: Report, signal?: AbortSignal) {
  const catalog = await scanCatalog(config, report, signal);
  signal?.throwIfAborted();
  report({ phase: "compare", variants: catalog.length });

  const remoteBySku = new Map<string, PancakeCatalogVariant[]>();
  for (const variant of catalog) {
    const sku = normalizeSku(variant.sku);
    if (!sku) continue;
    const rows = remoteBySku.get(sku) ?? [];
    rows.push(variant);
    remoteBySku.set(sku, rows);
  }

  return prisma.$transaction(async tx => {
    const auria = await tx.productVariant.findMany({
      orderBy: [{ sku: "asc" }, { id: "asc" }],
      select: { id: true, sku: true, name: true, product: { select: { name: true } } },
    });
    const previous = await tx.pancakeVariantMapping.findMany({
      where: { shopId: config.shopId },
      select: { auriaVariantId: true, pancakeVariationId: true, pancakeProductName: true, pancakeVariantName: true, pancakeSku: true },
    });
    const existing = new Map(previous.map(link => [link.auriaVariantId, link]));
    const linkedRemote = new Set(previous.map(link => link.pancakeVariationId));
    const auriaSkuCount = new Map<string, number>();
    for (const variant of auria) {
      const sku = normalizeSku(variant.sku);
      auriaSkuCount.set(sku, (auriaSkuCount.get(sku) ?? 0) + 1);
    }

    const counts: SkuMatchResult["counts"] = { mapped: 0, existing: 0, unmatched: 0, ambiguous: 0, unavailable: 0, alreadyLinked: 0 };
    const rows: SkuMatchRow[] = [];
    const writes: Prisma.PancakeVariantMappingCreateManyInput[] = [];
    for (const variant of auria) {
      const row = { id: variant.id, sku: variant.sku, productName: variant.product.name, variantName: variant.name };
      const linked = existing.get(variant.id);
      const sku = normalizeSku(variant.sku);
      const candidates = remoteBySku.get(sku) ?? [];
      const candidate = candidates[0];
      let status: SkuMatchRow["status"];
      if (linked) status = "existing";
      else if (!candidate) status = "unmatched";
      else if (candidates.length > 1 || auriaSkuCount.get(sku)! > 1) status = "ambiguous";
      else if (candidate.locked) status = "unavailable";
      else if (linkedRemote.has(candidate.id)) status = "alreadyLinked";
      else {
        status = "mapped";
        writes.push({
          shopId: config.shopId, auriaVariantId: variant.id,
          pancakeProductId: candidate.productId, pancakeVariationId: candidate.id,
          pancakeProductName: candidate.productName, pancakeVariantName: candidate.variantName, pancakeSku: candidate.sku,
        });
      }

      counts[status]++;
      const details = linked ? {
        pancakeName: [linked.pancakeProductName, linked.pancakeVariantName].filter(Boolean).join(" · "),
        pancakeSku: linked.pancakeSku,
      } : candidates.length === 1 ? {
        pancakeName: [candidate.productName, candidate.variantName].filter(Boolean).join(" · "),
        pancakeSku: candidate.sku,
      } : {};
      rows.push({ ...row, status, ...details });
    }

    signal?.throwIfAborted();
    report({ phase: "save", matches: writes.length });
    for (let index = 0; index < writes.length; index += 1_000) {
      await tx.pancakeVariantMapping.createMany({ data: writes.slice(index, index + 1_000) });
    }
    return { auriaCount: auria.length, pancakeCount: catalog.length, counts, rows } satisfies SkuMatchResult;
  }, { isolationLevel: "Serializable" });
}

export function skuMatchErrorMessage(error: unknown) {
  if (error instanceof SkuMatchError) return error.message;
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2003", "P2034"].includes(error.code)) {
    return "The mappings or Auria catalog changed during the run. Run the match again.";
  }
  if (error instanceof PancakeError && error.code === "REQUEST_REJECTED") {
    return "Pancake rejected the catalog request. Check the shop connection and try again.";
  }
  if (error instanceof PancakeError && error.code === "RESPONSE_MISMATCH") {
    return "Pancake returned unexpected catalog data. No mappings were saved.";
  }
  return "Could not finish matching SKUs. Try again.";
}
