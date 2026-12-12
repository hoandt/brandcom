import type { ReelSizeGuideEntry, ReelVariant } from "./reels";

const tones: Record<string, string> = {
  da: "#c99576", nude: "#c99576", "da sang": "#eac6a8", "light nude": "#eac6a8",
  "da tu nhien": "#bd896c", "natural nude": "#bd896c", kem: "#ebd8c1", cream: "#ebd8c1",
  trong: "#f6eee4", "trong suot": "#f6eee4", clear: "#f6eee4", transparent: "#f6eee4",
  den: "#252426", black: "#252426", trang: "#f5f2ed", white: "#f5f2ed",
  nau: "#926752", brown: "#926752", beige: "#dcbc9c",
};
const clothingSizes = ["xxs", "xs", "s", "m", "l", "xl", "xxl", "xxxl"];
const sizePattern = "(?:cup\\s+)?(?:xxxs|xxxl|xxl|xxs|xl|xs|[a-gslm])";
const packPattern = /^(\d+)\s*(?:cap|pairs?|pcs?)$/;

export function normalizeOption(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d").trim().replace(/\s+/g, " ");
}

function normalizeSize(value: string) {
  return normalizeOption(value).replace(/^cup\s+/, "");
}

function compareSizes(a: string, b: string) {
  const first = normalizeSize(a);
  const second = normalizeSize(b);
  const rank = (size: string) => {
    const index = clothingSizes.indexOf(size);
    return index === -1 ? size.charCodeAt(0) + clothingSizes.length : index;
  };
  return rank(first) - rank(second);
}

function packCount(value: string) {
  return Number(packPattern.exec(normalizeOption(value))?.[1]) || 0;
}

export function getReelVariantOptions(variants: ReelVariant[]) {
  const labels = variants.map(({ name }) => name.split(/\/|\s+-\s+/).map((value) => value.trim()));
  const columns = labels[0]?.length ?? 0;
  const fallback = {
    variants: variants.map((variant) => ({ ...variant, options: [variant.name.trim()] })),
    groups: [{ kind: "variant" as const, values: [...new Set(variants.map(({ name }) => name.trim()))] }],
  };
  if (!columns || labels.some((options) => options.length !== columns || options.includes(""))) return fallback;

  const groups = Array.from({ length: columns }, (_, index) => {
    const values = [...new Set(labels.map((options) => options[index]))];
    const normalized = values.map(normalizeOption);
    if (normalized.every((value) => Object.hasOwn(tones, value.replace(/^mau /, "")))) return { kind: "tone" as const, values };
    if (normalized.every((value) => /^(?:xxs|xs|s|m|l|xl|xxl|xxxl|(?:cup )?[a-g])$/.test(value))) return { kind: "size" as const, values: values.sort(compareSizes) };
    if (normalized.every((value) => packPattern.test(value))) return { kind: "pack" as const, values: values.sort((a, b) => packCount(a) - packCount(b)) };
    return { kind: "variant" as const, values };
  });
  if ((columns > 1 && groups.some(({ kind }) => kind === "variant")) ||
    new Set(labels.map((options) => JSON.stringify(options.map(normalizeOption)))).size !== variants.length) return fallback;

  return { variants: variants.map((variant, index) => ({ ...variant, options: labels[index] })), groups };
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
    variant.options.every((option, position) => position === group || pack.options[position] === option) &&
    packCount(variant.options[group]) > 0 && packCount(variant.options[group]) < quantity,
  ).sort((a, b) => packCount(b.options[group]) - packCount(a.options[group]) || a.price - b.price)[0];
  if (!reference) return;

  const referenceTotal = reference.price * quantity / packCount(reference.options[group]);
  const percent = Math.floor((1 - pack.price / referenceTotal) * 100 + Number.EPSILON * 100);
  return percent > 0 ? { percent, reference: reference.options[group] } : undefined;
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
  return [...entries.values()].sort((a, b) => compareSizes(a.size, b.size));
}

export function getReelSwatch(value: string) {
  return tones[normalizeOption(value).replace(/^mau /, "")];
}
