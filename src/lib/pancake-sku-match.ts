export type SkuMatchStatus = "mapped" | "existing" | "unmatched" | "ambiguous" | "unavailable" | "alreadyLinked";
export type SkuMatchRow = {
  id: string;
  sku: string;
  productName: string;
  variantName: string;
  status: SkuMatchStatus;
  pancakeName?: string;
  pancakeSku?: string | null;
};
export type SkuMatchResult = {
  auriaCount: number;
  pancakeCount: number;
  counts: Record<SkuMatchStatus, number>;
  rows: SkuMatchRow[];
};
export type SkuMatchProgress =
  | { phase: "fetch"; pages: number; variants: number; totalPages?: number }
  | { phase: "compare"; variants: number }
  | { phase: "save"; matches: number };
export type SkuMatchEvent =
  | { type: "progress"; progress: SkuMatchProgress }
  | { type: "result"; result: SkuMatchResult }
  | { type: "error"; error: string };
