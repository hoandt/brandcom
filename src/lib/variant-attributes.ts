const bundleSizes = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "5XL", "6XL"];
const cupSizeRegex = /^(?:cup\s+)?([a-g])$/i;
const leadingPackRegex = /^(?:combo\s+)?([1-9]\d{0,2})\s*(?:cặp|cap|pairs?|pcs?)(?:\s+(.+))?$/iu;
const trailingPackRegex = /^(.+?)\s+(?:combo\s+)?([1-9]\d{0,2})\s*(?:cặp|cap|pairs?|pcs?)$/iu;

const colorSwatches: Record<string, string> = {
  da: "#d8b597",
  nude: "#d8b597",
  "da sang": "#eac6a8",
  "light nude": "#eac6a8",
  "da tu nhien": "#bd896c",
  "natural nude": "#bd896c",
  den: "#252120",
  black: "#252120",
  kem: "#e9dec8",
  cream: "#e9dec8",
  beige: "#dcbc9c",
  trang: "#faf8f1",
  white: "#faf8f1",
  trong: "#f6eee4",
  "trong suot": "#f6eee4",
  clear: "#f6eee4",
  transparent: "#f6eee4",
  nau: "#825b46",
  brown: "#825b46",
};

const canonicalColorLabels: Record<string, string> = {
  da: "Da",
  "da sang": "Da sáng",
  "da tu nhien": "Da tự nhiên",
  den: "Đen",
  kem: "Kem",
  trang: "Trắng",
  trong: "Trong",
  "trong suot": "Trong suốt",
  nau: "Nâu",
};

export function normalizeOptionKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d")
    .replace(/\s+/g, " ");
}

export function getColorSwatch(label: string): string | undefined {
  const key = normalizeOptionKey(label).replace(/^mau /, "");
  return Object.hasOwn(colorSwatches, key) ? colorSwatches[key] : undefined;
}

function formatColorLabel(raw: string): string {
  const collapsed = raw.trim().replace(/\s+/g, " ");
  const key = normalizeOptionKey(collapsed).replace(/^mau /, "");
  return Object.hasOwn(canonicalColorLabels, key) ? canonicalColorLabels[key] : collapsed;
}

export function getSizeRank(size: string): number {
  const upper = size.trim().toUpperCase();
  const clothingIdx = bundleSizes.indexOf(upper);
  if (clothingIdx !== -1) return clothingIdx;
  const cup = cupSizeRegex.exec(normalizeOptionKey(size));
  if (cup) return bundleSizes.length + cup[1].toUpperCase().charCodeAt(0);
  return 1000;
}

export function compareSizes(a: string, b: string): number {
  return getSizeRank(a) - getSizeRank(b) || a.localeCompare(b, "vi");
}

function classifySingleToken(raw: string): { kind: "color" | "size"; value: string } | null {
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  if (getColorSwatch(trimmed)) {
    return { kind: "color", value: formatColorLabel(trimmed) };
  }
  const upper = trimmed.toUpperCase();
  if (bundleSizes.includes(upper)) {
    return { kind: "size", value: upper };
  }
  const cup = cupSizeRegex.exec(normalizeOptionKey(trimmed));
  if (cup) {
    const hasCupPrefix = /^cup\s+/i.test(trimmed);
    return { kind: "size", value: hasCupPrefix ? `Cup ${cup[1].toUpperCase()}` : cup[1].toUpperCase() };
  }
  return null;
}

export interface ParsedVariantAttributes {
  color: string | null;
  size: string | null;
  pairCount: number | null;
  unparsed: boolean;
}

export function parseVariantAttributes(name: string): ParsedVariantAttributes {
  const parts = name
    .trim()
    .split(/\s*(?:\/|\s-\s)\s*/)
    .map((part) => part.trim().replace(/\s+/g, " "))
    .filter(Boolean);

  if (parts.length === 0) return { color: null, size: null, pairCount: null, unparsed: true };

  let color: string | null = null;
  let size: string | null = null;
  let pairCount: number | null = null;

  for (const part of parts) {
    let remainder: string | null = part;

    const leadPack = leadingPackRegex.exec(part);
    if (leadPack) {
      if (pairCount !== null) return { color: null, size: null, pairCount: null, unparsed: true };
      pairCount = Number(leadPack[1]);
      remainder = leadPack[2]?.trim() || null;
    } else {
      const trailPack = trailingPackRegex.exec(part);
      if (trailPack) {
        if (pairCount !== null) return { color: null, size: null, pairCount: null, unparsed: true };
        pairCount = Number(trailPack[2]);
        remainder = trailPack[1]?.trim() || null;
      }
    }

    if (!remainder) continue;

    const classified = classifySingleToken(remainder);
    if (!classified) return { color: null, size: null, pairCount: null, unparsed: true };

    if (classified.kind === "color") {
      if (color !== null) return { color: null, size: null, pairCount: null, unparsed: true };
      color = classified.value;
    } else {
      if (size !== null) return { color: null, size: null, pairCount: null, unparsed: true };
      size = classified.value;
    }
  }

  return { color, size, pairCount, unparsed: false };
}

export function extractConsistentVariantAxes<T extends { name: string }>(variants: readonly T[]) {
  const parsed = variants.map((variant) => parseVariantAttributes(variant.name));
  const isConsistent =
    variants.length > 1
    && parsed.every((option) => !option.unparsed)
    && parsed.every((option) =>
      Boolean(option.color) === Boolean(parsed[0].color)
      && Boolean(option.size) === Boolean(parsed[0].size)
      && (option.pairCount !== null) === (parsed[0].pairCount !== null)
    )
    && new Set(
      parsed.map((option) =>
        `${option.color ? normalizeOptionKey(option.color) : ""}:${option.size ? normalizeOptionKey(option.size) : ""}:${option.pairCount ?? ""}`
      ),
    ).size === variants.length;

  return { parsed, isConsistent };
}
