import { notFound } from "next/navigation";
import Link from "next/link";
import { cache } from "react";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/admin-access";
import { prisma } from "@/lib/prisma";
import { AdminProductQuickEdit } from "@/components/admin/admin-product-quick-edit";
import { ProductClient } from "./product-client";
import { ProductReviews } from "@/components/storefront/product-reviews";
import { ProductSelectionCard } from "@/components/storefront/product-selection-card";
import { RecentlyViewedProducts } from "@/components/storefront/recently-viewed-products";
import { getProductSelectionCard } from "@/components/storefront/product-selection-data.server";
import { getCachedRelatedProducts } from "@/lib/related-products.server";
import { renderProductDetailCopy } from "./product-detail-copy";
import { createReviewPreview } from "./review-preview.server";
import type { Metadata } from "next";
import { brandConfig } from "@/lib/brand-config";
import { marked } from "marked";
import { getCategoryPath } from "@/lib/categories";
import { getTranslations } from "next-intl/server";
import { getStoreSettings } from "@/lib/store-settings";
import { storefrontProductCache } from "@/lib/storefront-product-cache";
import { getBogoCardVariants } from "@/lib/voucher/public-offers.server";
import { getProductPromotion } from "@/lib/product-promotion.server";
import { hasLiveBundlePrices } from "@/lib/auria-product-offers";
import { getProductGalleryVideos } from "@/lib/homepage-video-feed";
import palette from "@/components/storefront/product-palette.module.css";
import { cn, formatPrice, formatStorefrontProductName } from "@/lib/utils";

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<{
    preview?: string | string[];
    variant?: string | string[];
    quickOrder?: string | string[];
    view?: string | string[];
  }>;
};

async function markdownToPlainText(input?: string | null): Promise<string> {
  if (!input) return "";
  const html = await marked.parse(input);
  return html
    .replace(/<[^>]*>?/gm, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateMetaDescription(text: string, maxLength = 160): string {
  if (text.length <= maxLength) return text;
  const sliced = text.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  return `${(lastSpace > 80 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

const getProduct = cache(async (slug: string) => {
  const settings = await getStoreSettings();
  // Render the current repriced bundle prices in the initial HTML and product metadata.
  const cacheSeconds = hasLiveBundlePrices(slug) ? 0 : settings.productCacheSeconds;
  return storefrontProductCache(["detail", slug], cacheSeconds, async () => {
    const product = await prisma.product.findUnique({
      where: { slug },
      select: {
        id: true, slug: true, name: true, status: true,
        description: true, overview: true, materials: true, care: true,
        cardHoverVideoUrl: true, cardHoverImageUrl: true,
        images: {
          orderBy: { position: "asc" },
          select: { id: true, url: true, alt: true, position: true },
        },
        variants: {
          where: { isActive: true },
          select: { id: true, sku: true, name: true, stock: true, price: true, comparePrice: true, imageUrl: true },
        },
        categories: { select: { id: true } },
        reviews: {
          where: { status: "APPROVED" },
          select: { rating: true },
        },
      },
    });
    if (!product) return null;
    return {
      ...product,
      variants: product.variants.map((variant) => ({
        ...variant,
        price: variant.price.toString(),
        comparePrice: variant.comparePrice?.toString() ?? null,
      })),
    };
  });
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const product = await getProduct(slug);

  if (!product || product.status !== "ACTIVE") {
    return {
      title: "Product Not Found",
      robots: { index: false, follow: false },
    };
  }

  const siteUrl = brandConfig.siteUrl.replace(/\/$/, "");
  const canonicalUrl = `${siteUrl}/${locale}/products/${slug}`;
  const rawDescription =
    (await markdownToPlainText(product.overview)) ||
    (await markdownToPlainText(product.description));
  const metaDescription = truncateMetaDescription(rawDescription || product.name);
  const ogImages = product.images
    .filter((img) => Boolean(img.url))
    .map((img) => ({
      url: img.url,
      alt: img.alt || product.name,
    }));

  return {
    title: product.name,
    description: metaDescription,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        vi: `${siteUrl}/vi/products/${slug}`,
        en: `${siteUrl}/en/products/${slug}`,
        th: `${siteUrl}/th/products/${slug}`,
        "x-default": `${siteUrl}/vi/products/${slug}`,
      },
    },
    openGraph: {
      title: product.name,
      description: metaDescription,
      url: canonicalUrl,
      type: "website",
      locale: locale === "vi" ? "vi_VN" : locale === "th" ? "th_TH" : "en_US",
      images: ogImages,
    },
    twitter: {
      card: "summary_large_image",
      title: product.name,
      description: metaDescription,
      images: ogImages.map((img) => img.url),
    },
  };
}

export default async function ProductPage({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  const { preview, variant: variantId, quickOrder, view } = await searchParams;
  const galleryView = view === "gallery";
  const confirmationId = typeof quickOrder === "string" && /^[a-f0-9]{32}$/.test(quickOrder) ? quickOrder : undefined;
  const reviewPreview = process.env.NODE_ENV === "development" && preview !== "off"
    ? createReviewPreview() : undefined;

  const [product, session] = await Promise.all([getProduct(slug), auth()]);
  const isAdmin = isAdminEmail(session?.user?.email);

  if (!product || (product.status !== "ACTIVE" && !isAdmin)) {
    notFound();
  }
  const initialVariantId = product.variants.find(variant => variant.id === variantId && variant.stock > 0)?.id;

  const categoryIds = product.categories.map(({ id }) => id);
  const settings = await getStoreSettings();
  const [allCategories, tProduct, tNavbar, promotion, videos, related, tSelection, bogoVariants] = await Promise.all([
    storefrontProductCache(["breadcrumb-categories"], settings.categoryCacheSeconds, () => prisma.category.findMany({
      where: { isActive: true },
      select: { id: true, name: true, slug: true, parentId: true },
    })),
    getTranslations("Product"),
    getTranslations("Navbar"),
    getProductPromotion(slug, settings.productCacheSeconds),
    getProductGalleryVideos(locale, product, settings.productCacheSeconds),
    getCachedRelatedProducts(product.id, categoryIds, settings.productCacheSeconds),
    getTranslations("Homepage.productSelection"),
    getBogoCardVariants(),
  ]);
  const categoryPath = product.categories
    .map((category) => getCategoryPath(allCategories, category.id))
    .sort((a, b) => b.length - a.length)[0] ?? [];
  const breadcrumbs = [
    { label: tProduct("home"), href: `/${locale}` },
    { label: tNavbar("allProducts"), href: `/${locale}/collections/all` },
    ...categoryPath.map((category) => ({ label: category.name, href: `/${locale}/categories/${category.slug}` })),
    { label: product.name },
  ];

  // Compile markdown fields on the server
  const [compiledDescription, compiledOverview, compiledMaterials, compiledCare, plainOverview, plainDescription] =
    await Promise.all([
      renderProductDetailCopy(product.description, "description"),
      product.overview ? marked.parse(product.overview) : Promise.resolve(""),
      renderProductDetailCopy(product.materials, "materials"),
      renderProductDetailCopy(product.care, "care"),
      markdownToPlainText(product.overview),
      markdownToPlainText(product.description),
    ]);

  const siteUrl = brandConfig.siteUrl.replace(/\/$/, "");
  const productUrl = `${siteUrl}/${locale}/products/${slug}`;
  const currency = settings.currency || "VND";
  const formatSchemaPrice = (value: number) =>
    currency === "VND" ? Math.round(value).toString() : value.toFixed(2);

  const variantPrices = product.variants.map((v) => Number(v.price)).filter((n) => Number.isFinite(n));
  const lowPrice = variantPrices.length > 0 ? Math.min(...variantPrices) : 0;
  const highPrice = variantPrices.length > 0 ? Math.max(...variantPrices) : 0;
  const reelPrice = variantPrices.length ? formatPrice(lowPrice, locale, currency) : tSelection("contact");

  const reviewCount = product.reviews?.length ?? 0;
  const averageRating =
    reviewCount > 0
      ? Number(
          (
            product.reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount
          ).toFixed(1)
        )
      : null;

  // Construct JSON-LD Structured Data for SEO and AI Bot Crawlers
  const jsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${productUrl}#product`,
    url: productUrl,
    name: product.name,
    image: product.images.map((img) => img.url),
    description: plainOverview || plainDescription || product.name,
    sku: product.variants[0]?.sku || product.id,
    brand: {
      "@type": "Brand",
      name: settings.storeName || brandConfig.name,
    },
    ...(product.materials ? { material: await markdownToPlainText(product.materials) } : {}),
    ...(averageRating && reviewCount > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: averageRating,
            reviewCount,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
    ...(product.variants.length > 0
      ? {
          offers: {
            "@type": "AggregateOffer",
            url: productUrl,
            priceCurrency: currency,
            lowPrice: formatSchemaPrice(lowPrice),
            highPrice: formatSchemaPrice(highPrice),
            offerCount: product.variants.length.toString(),
            offers: product.variants.map((v) => ({
              "@type": "Offer",
              name: v.name,
              sku: v.sku,
              price: formatSchemaPrice(Number(v.price)),
              priceCurrency: currency,
              availability:
                v.stock > 0
                  ? "https://schema.org/InStock"
                  : "https://schema.org/OutOfStock",
              url: productUrl,
              itemCondition: "https://schema.org/NewCondition",
            })),
          },
        }
      : {}),
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: breadcrumbs.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.label,
      item: item.href ? `${siteUrl}${item.href}` : productUrl,
    })),
  };
  return (
    <div className={`${palette.theme} ${palette.quiet} min-h-screen bg-background pb-32 selection:bg-border lg:pb-0`}>
      {/* Schema.org / JSON-LD for Search Engines & AI Bots */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([jsonLd, breadcrumbJsonLd]) }}
      />

      <ProductClient
        key={`${initialVariantId ?? product.id}:${galleryView ? "gallery" : "default"}`}
        galleryView={galleryView}
        initialVariantId={initialVariantId}
        signedIn={Boolean(session?.user?.id && session.user.email)}
        quickOrderConfirmationId={confirmationId}
        promotion={promotion}
        reviewPreview={reviewPreview}
        currency={currency}
        ratingSummary={{ total: reviewCount, average: averageRating ?? 0 }}
        product={{
          id: product.id,
          name: product.name,
          slug: product.slug,
          images: product.images,
          videos,
          reelProduct: {
            slug: product.slug,
            href: `/${locale}/products/${product.slug}#top`,
            title: formatStorefrontProductName(product.name, locale),
            image: product.images[0]?.url,
            price: lowPrice < highPrice ? tSelection("fromPrice", { price: reelPrice }) : reelPrice,
          },
          cardHoverImageUrl: product.cardHoverImageUrl,
          variants: product.variants.map((v) => ({
            id: v.id,
            sku: v.sku,
            name: v.name,
            stock: v.stock,
            price: Number(v.price),
            comparePrice: v.comparePrice ? Number(v.comparePrice) : null,
            imageUrl: v.imageUrl,
          })),
        }}
        details={{
          description: compiledDescription,
          overview: compiledOverview,
          materials: compiledMaterials,
          care: compiledCare,
        }}
      />
      {related.length > 0 && (
        <section className="storefront-content border-t border-border py-4 sm:py-5" aria-labelledby="related-products-title">
          <h2 id="related-products-title" className="mt-0 mb-3 font-heading text-xl font-medium leading-tight sm:text-2xl">
            {tProduct("relatedProducts")}
          </h2>
          <ul className="m-0 grid grid-cols-2 gap-x-3 gap-y-4 p-0 sm:gap-x-4 lg:grid-cols-4">
            {related.map(item => (
              <ProductSelectionCard key={item.id} locale={locale} compact
                product={getProductSelectionCard(item, tSelection, { locale, currency, bogoVariants })} />
            ))}
          </ul>
        </section>
      )}
      <RecentlyViewedProducts currentProductId={product.id} />
      <nav aria-label={tProduct("breadcrumbs")} className="storefront-content border-t border-border py-2 text-xs text-muted-foreground">
        <ol className="m-0 flex min-w-0 items-center gap-2">
          {breadcrumbs.map(({ label, href }, index) => (
            <li key={href ?? label} className={cn(
              "flex min-w-0 items-center gap-2",
              index > 0 && index < breadcrumbs.length - 2 && "hidden sm:flex",
              href && "shrink-0",
            )} aria-current={href ? undefined : "page"}>
              {index > 0 && <span aria-hidden="true" className="text-border">/</span>}
              {href
                ? <Link href={href} className="max-w-[42vw] truncate hover:text-foreground hover:underline">{label}</Link>
                : <span className="truncate text-foreground">{label}</span>}
            </li>
          ))}
        </ol>
      </nav>
      <ProductReviews key={product.id} productId={product.id} productName={product.name} preview={reviewPreview?.reviewData} />
      {isAdmin && (
        <AdminProductQuickEdit
          productId={product.id}
          slug={product.slug}
          locale={locale}
          status={product.status}
        />
      )}
    </div>
  );
}
