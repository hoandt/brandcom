import type { getTranslations } from "next-intl/server";
import type { Prisma } from "@/generated/prisma/client";
import { formatPrice, formatStorefrontProductName } from "@/lib/utils";
import type { SelectionProduct } from "./product-selection-card";

export const productSelectionCardSelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  overview: true,
  images: { select: { url: true }, orderBy: { position: "asc" } },
  variants: {
    where: { isActive: true },
    orderBy: [{ price: "asc" }, { name: "asc" }],
    select: { id: true, name: true, sku: true, stock: true, price: true, imageUrl: true },
  },
} satisfies Prisma.ProductSelect;

type ProductSelectionRecord = Prisma.ProductGetPayload<{ select: typeof productSelectionCardSelect }>;
type ProductSelectionVariant = ProductSelectionRecord["variants"][number];
type ProductSelectionSource = Omit<ProductSelectionRecord, "variants"> & {
  variants: (Omit<ProductSelectionVariant, "price"> & { price: ProductSelectionVariant["price"] | string })[];
};
type ProductSelectionTranslations = Awaited<ReturnType<typeof getTranslations<"Homepage.productSelection">>>;

const letterSizes = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"];
const cupSizes = ["A", "B", "C", "D", "E", "F"];

const packshots: Record<string, { filename: string; framing: NonNullable<SelectionProduct["framing"]> }> = {
  "ao-dan-nguc-giot-nuoc": {
    filename: "1791780102684-1791778509538_282073252119084964_8384377736422963477_6a0c10326f6316b38ce8f3d88aa58f47.jpg",
    framing: { width: 100, centerY: 46 },
  },
  "mieng-dan-nhu-hoa-thong-hoi-loc-xoay": {
    filename: "1791780178056-1791778533905_282073252119084964_8384377736422963477_ea7db6d27db5bec84a605b3807cccc9c.jpg",
    framing: { width: 88, centerX: 53, centerY: 46, shadowTop: 69 },
  },
  "mieng-dan-nhu-hoa-tron": {
    filename: "1791780249750-1791778537441_282073252119084964_8384377736422963477_467ad73096ec199b0d041c644e80994e.jpg",
    framing: { width: 82 },
  },
  "ao-dan-tron-su-don-5cm": {
    filename: "1791780796210-1791780754275_282073252119084964_8384377736422963477_327b8f71344a2af7c5c3be8847180065.jpg",
    framing: { width: 90, centerX: 49, centerY: 49 },
  },
  "mieng-dan-nhu-hoa-nhiet-tu-than": {
    filename: "1791787252659-1791778537441_282073252119084964_8384377736422963477_467ad73096ec199b0d041c644e80994e.jpg",
    framing: { width: 82 },
  },
  "combo-2-mieng-dan-nhu-hoa-tron-10cm": {
    filename: "1791787217730-1791778537441_282073252119084964_8384377736422963477_467ad73096ec199b0d041c644e80994e.jpg",
    framing: { width: 82 },
  },
  "mieng-dan-keo-giot-nuoc-thong-hoi-loc-xoay": {
    filename: "1791787134753-1791779901447_282073252119084964_8384377736422963477_88808261b9d95007a3be6f0f7bab4ec9.jpg",
    framing: { width: 100, centerX: 54, centerY: 48, shadowTop: 77 },
  },
};

const swatchPalette = {
  nude: "#d8ad90",
  black: "#282426",
  clear: "#f7ede6",
  cream: "#ecddc9",
  brown: "#926752",
};

const colorNames: Record<string, keyof typeof swatchPalette> = {
  da: "nude", "mau da": "nude", nude: "nude",
  den: "black", black: "black",
  trong: "clear", "trong suot": "clear", clear: "clear", transparent: "clear",
  kem: "cream", beige: "cream", cream: "cream",
  nau: "brown", brown: "brown",
};

const splitVariantName = (name: string) => name.split(/\/|\s+-\s+/).map((part) => part.trim());

function variantColor(name: string) {
  for (const part of splitVariantName(name)) {
    const key = part.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
    if (Object.hasOwn(colorNames, key)) return colorNames[key];
  }
}

export function getProductSelectionCard(
  product: ProductSelectionSource,
  t: ProductSelectionTranslations,
  { locale, currency, badge, bogoVariants, groups = [] }: {
    locale: string;
    currency?: string;
    badge?: SelectionProduct["badge"];
    bogoVariants?: ReadonlySet<string>;
    groups?: SelectionProduct["groups"];
  },
): SelectionProduct {
  const options = product.variants.flatMap(({ name }) => splitVariantName(name.toUpperCase()));
  const counts = [...new Set(options.flatMap((option) => {
    const pair = /^(\d+)\s*cặp$/iu.exec(option);
    return pair ? [Number(pair[1])] : [];
  }))].sort((a, b) => a - b);
  const firstCount = counts[0];
  const lastCount = counts.at(-1);
  const pairLabel = firstCount === undefined || lastCount === undefined
    ? ""
    : firstCount === lastCount
      ? t("pairs", { count: firstCount })
      : t("pairRange", { min: firstCount, max: lastCount });
  const sizes = letterSizes.filter((size) => options.includes(size));
  const cups = cupSizes.filter((size) => options.includes(size) || options.includes("CUP " + size));
  const specifications = [product.overview, product.description].filter(Boolean).join(" ")
    .replaceAll("**", "").replace(/<[^>]*>/g, " ");
  const diameter = /đường kính\s*:?\s*(\d+(?:[.,]\d+)?)\s*cm/iu.exec(specifications)?.[1];
  const name = formatStorefrontProductName(product.name, locale);
  const namedBundle = firstCount !== undefined && counts.length === 1 && /^Combo \d+ miếng dán/iu.test(name);
  const title = name;
  const details = [
    diameter && !title.includes(diameter + " cm") ? diameter + " cm" : "",
    namedBundle ? "" : pairLabel,
    cups.length ? t("cups", { sizes: cups.join("/") }) : "",
    sizes.length ? t("sizes", { sizes: sizes.join("/") }) : "",
  ].filter(Boolean).join(" · ");
  const variants = product.variants.map(({ id, name, sku, stock, price, imageUrl }) => ({
    id, name, sku, stock,
    amount: Number(price),
    price: formatPrice(Number(price), locale, currency),
    image: imageUrl || undefined,
    color: variantColor(name),
  }));
  const firstVariant = variants[0];
  const lastVariant = variants.at(-1);
  const price = firstVariant && lastVariant && firstVariant.amount < lastVariant.amount
    ? t("fromPrice", { price: firstVariant.price })
    : firstVariant?.price || t("contact");
  const colors = new Set(variants.flatMap(({ color }) => color ? [color] : []));
  const swatches = Array.from(colors, (id) => ({ id, label: t(`colors.${id}`), hex: swatchPalette[id] }));

  const preferences = packshots[product.slug];
  const photos = [
    ...product.images.map(({ url }) => url),
    ...product.variants.flatMap(({ imageUrl }) => imageUrl ? [imageUrl] : []),
  ];
  const preferredPhoto = preferences && photos.find((url) => url.endsWith("/" + preferences.filename));

  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    title,
    details,
    price,
    image: preferredPhoto || photos[0],
    framing: preferredPhoto ? preferences.framing : undefined,
    badge,
    bogoVariantId: variants.find(({ id }) => bogoVariants?.has(id))?.id,
    swatches,
    variants,
    groups,
  };
}
