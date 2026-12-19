import type { ReelSizeGuideEntry, ReelVariant } from "./reels";
import {
  compareSizes as compareSharedSizes,
  extractConsistentVariantAxes,
  getColorSwatch,
  normalizeOptionKey,
} from "./variant-attributes";

const sizePattern = "(?:cup\\s+)?(?:xxxs|xxxl|xxl|xxs|xl|xs|[a-gslm])";
const packPattern = /^(\d+)\s*(?:cap|pairs?|pcs?)$/;

export function normalizeOption(value: string) {
  return normalizeOptionKey(value);
}

function normalizeSize(value: string) {
  return normalizeOption(value).replace(/^cup\s+/, "");
}

function packCount(value?: string) {
  return Number(packPattern.exec(normalizeOption(value ?? ""))?.[1]) || 0;
}

export function getReelVariantOptions(variants: ReelVariant[]) {
  const { parsed, isConsistent } = extractConsistentVariantAxes(variants);
  if (isConsistent) {
    const groups: { kind: "tone" | "size" | "pack"; values: string[] }[] = [];
    const hasColor = parsed[0].color !== null;
    const hasSize = parsed[0].size !== null;
    const hasPack = parsed[0].pairCount !== null;

    if (hasColor) {
      groups.push({
        kind: "tone",
        values: [...new Set(parsed.map((item) => item.color!))],
      });
    }
    if (hasSize) {
      groups.push({
        kind: "size",
        values: [...new Set(parsed.map((item) => item.size!))].sort(compareSharedSizes),
      });
    }
    if (hasPack) {
      const counts = [...new Set(parsed.map((item) => item.pairCount!))].sort((a, b) => a - b);
      groups.push({
        kind: "pack",
        values: counts.map((count) => `${count} cặp`),
      });
    }

    if (groups.length > 0) {
      return {
        variants: variants.map((variant, index) => {
          const item = parsed[index];
          const options: string[] = [];
          if (hasColor) options.push(item.color!);
          if (hasSize) options.push(item.size!);
          if (hasPack) options.push(`${item.pairCount!} cặp`);
          return { ...variant, options };
        }),
        groups,
      };
    }
  }

  return {
    variants: variants.map((variant) => ({ ...variant, options: [variant.name.trim()] })),
    groups: [{ kind: "variant" as const, values: [...new Set(variants.map(({ name }) => name.trim()))] }],
  };
}

export function getReelPackSavings<T extends ReelVariant & { options: string[] }>(
  pack: T,
  group: number,
  variants: readonly T[],
) {
  const quantity = packCount(pack.options[group]);
  if (quantity <= 1 || pack.price <= 0) return;
  const reference = variants.filter((variant) =>
    variant.stock > 0 && variant.price > 0 &&
    variant.options.length === pack.options.length &&
    variant.options.every((option, position) => position === group || pack.options[position] === option) &&
    packCount(variant.options[group]) > 0 && packCount(variant.options[group]) < quantity,
  ).sort((a, b) => packCount(a.options[group]) - packCount(b.options[group]) || a.price - b.price)[0];
  if (!reference) return;

  const referenceCount = packCount(reference.options[group]);
  const referenceTotal = reference.price * quantity / referenceCount;
  const amount = referenceTotal - pack.price;
  const percent = Math.round(amount / referenceTotal * 100);
  return percent > 0 ? { percent, amount, referenceCount } : undefined;
}

export function getReelSizeGuide(copy: (string | null)[], variants: ReelVariant[]): ReelSizeGuideEntry[] {
  const sizes = getReelVariantOptions(variants).groups.find(({ kind }) => kind === "size")?.values;
  if (!sizes?.length) return [];
  const displaySizes = new Map(sizes.map((size) => [normalizeSize(size), size]));
  const fitLines = /^(chieu dai|length|size|kich co|kich thuoc|vong nguc)\s*:\s*(.+)$/;
  const row = new RegExp(`^(${sizePattern})\\s*(?:[:=]\\s*|\\(\\s*)(?:(duoi|tren|under|over|<|>)\\s*)?(\\d+(?:[.,]\\d+)?)\\s*(?:cm)?(?:\\s*(?:-|–|den|to)\\s*(\\d+(?:[.,]\\d+)?)\\s*(?:cm)?)?\\s*\\)?$`);
  const entries = new Map<string, ReelSizeGuideEntry>();
  for (const section of copy) {
    if (!section) continue;
    const lines = section.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>|\*\*|_/g, "").split(/\r?\n/);
    for (const line of lines) {
      const match = fitLines.exec(normalizeOption(line.replace(/^\s*[-*+•]\s*/, "")));
      if (!match || !/\d\s*cm\b/.test(match[2])) continue;
      const kind = match[1] === "chieu dai" || match[1] === "length" ? "length" : "fit";
      for (const segment of match[2].split(/[;|]/)) {
        const part = row.exec(segment.trim());
        if (!part) continue;
        const [, rawSize, modifier, value, max] = part;
        const size = displaySizes.get(normalizeSize(rawSize));
        if (!size) continue;
        const prefix = modifier ? (["duoi", "under", "<"].includes(modifier) ? "< " : "> ") : "";
        const measurement = `${prefix}${value}${max ? `–${max}` : ""} cm`;
        const key = `${size}:${kind}`;
        if (!entries.has(key)) entries.set(key, { size, kind, measurement });
      }
    }
  }
  return [...entries.values()].sort((a, b) => compareSharedSizes(a.size, b.size));
}

export function getReelSwatch(value: string) {
  return getColorSwatch(value);
}
