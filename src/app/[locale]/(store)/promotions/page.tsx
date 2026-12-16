import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, Tag, Zap } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { PRODUCT_PROMOTION_CODE, validateProductPromotion } from "@/lib/product-promotion";
import { DEFAULT_STORE_SETTINGS, DEFAULT_TENANT_ID } from "@/lib/store-settings";
import { storefrontAlternates } from "@/lib/storefront-seo";
import { GRAB_CARRIER } from "@/lib/shipping/carrier-availability";
import { cn, formatPrice } from "@/lib/utils";
import { getBogoDiscount, getBogoReward, getBogoVariantIds, isBogoBenefit } from "@/lib/voucher/bogo";
import type { VoucherBenefit } from "@/lib/voucher/calculator";
import { isAutomaticShippingBenefit } from "@/lib/voucher/shipping-discount";
import { getBogoCardVariants, getPublicOffers } from "@/lib/voucher/public-offers.server";
import { PromotionItemsButton } from "@/components/store/promotion-items-button";
import { ProductSelectionCard } from "@/components/storefront/product-selection-card";
import { getProductSelectionCard, productSelectionCardSelect } from "@/components/storefront/product-selection-data.server";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ offer?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Promotions" });
  return {
    title: t("title"),
    description: t("intro"),
    alternates: storefrontAlternates(locale, "/promotions"),
  };
}

export default async function PromotionsPage({ params, searchParams }: Props) {
  const [{ locale }, { offer: selection }] = await Promise.all([params, searchParams]);
  const [t, tSelection, offers, settings, component] = await Promise.all([
    getTranslations({ locale, namespace: "Promotions" }),
    getTranslations({ locale, namespace: "Homepage.productSelection" }),
    getPublicOffers(),
    prisma.storeSettings.findUnique({ where: { tenantId: DEFAULT_TENANT_ID }, select: { currency: true } }),
    prisma.dynamicComponent.findUnique({ where: { code: PRODUCT_PROMOTION_CODE }, select: { isActive: true, content: true } }),
  ]);
  const config = component?.isActive ? validateProductPromotion(component.content).content : undefined;
  const linkedCodes = new Set([
    config?.defaults.flashVoucherCode,
    ...(config?.products.map(({ settings }) => settings.flashVoucherCode) ?? []),
  ].filter(Boolean).map(code => code?.trim().toUpperCase()));

  const campaigns = offers.flatMap(offer => {
    const benefit = offer.benefit as (VoucherBenefit & { isFlashSale?: boolean }) | null;
    if (!benefit) return [];
    const bogo = isBogoBenefit(benefit);
    if (benefit.scope === "bogo" && (!bogo || !offer.productIds.length)) return [];
    const reward = getBogoReward(benefit);
    if (benefit.type === "reward_percentage" && !reward) return [];
    if (benefit.scope === "payment" && benefit.isAutomatic === false) return [];
    const flash = benefit.isFlashSale === true || linkedCodes.has(offer.code);
    return [{ ...offer, benefit, bogo, reward, flash }];
  }).sort((a, b) => Number(b.flash) - Number(a.flash));
  const selected = campaigns.find(({ id }) => id === selection);
  const shown = selected ? [selected] : campaigns;
  const featured = shown.find(({ benefit }) => benefit.type === "cheapest_free");
  const featuredVariantIds = getBogoVariantIds(featured?.benefit);
  const allProducts = shown.some(({ productIds }) => !productIds.length);
  const eligibleVariants = {
    isActive: true,
    stock: { gt: 0 },
    ...(allProducts ? {} : { OR: shown.map(({ benefit, productIds }) => {
      const variantIds = getBogoVariantIds(benefit);
      return { productId: { in: productIds }, ...(variantIds ? { id: { in: [...variantIds] } } : {}) };
    }) }),
  };
  const [products, featuredVariants, bogoVariants] = await Promise.all([
    shown.length ? prisma.product.findMany({
      where: {
        status: "ACTIVE",
        variants: { some: eligibleVariants },
      },
      select: {
        ...productSelectionCardSelect,
        variants: { ...productSelectionCardSelect.variants, where: eligibleVariants },
      },
      orderBy: { name: "asc" },
    }) : [],
    featured ? prisma.productVariant.findMany({
      where: {
        productId: { in: featured.productIds },
        product: { status: "ACTIVE" },
        isActive: true,
        stock: { gt: 0 },
        ...(featuredVariantIds ? { id: { in: [...featuredVariantIds] } } : {}),
      },
      select: {
        id: true, productId: true, name: true, sku: true, price: true, imageUrl: true,
        product: {
          select: {
            name: true, slug: true,
            images: { orderBy: { position: "asc" }, take: 1, select: { url: true } },
          },
        },
      },
      orderBy: [{ price: "asc" }, { id: "asc" }],
    }) : [],
    getBogoCardVariants(selected?.id),
  ]);

  const base = `/${locale}/promotions`;
  const currency = settings?.currency ?? DEFAULT_STORE_SETTINGS.currency;
  const money = (amount: number) => formatPrice(amount, locale, currency);
  const featuredByProduct = new Map<string, (typeof featuredVariants)[number]>();
  for (const variant of featuredVariants) {
    if (!featuredByProduct.has(variant.productId)) featuredByProduct.set(variant.productId, variant);
  }
  const campaignFeature = featuredByProduct.size ? featured : undefined;
  const featureProducts = [...featuredByProduct.values()].slice(0, 2);
  const [first, second] = featureProducts;
  const pair = featuredVariants.length === 2 && first && second
    ? [first, second].map(({ id, product, name, sku, price, imageUrl }) => ({
      variantId: id, productSlug: product.slug, productName: product.name, variantName: name,
      sku, price: Number(price), quantity: 1, image: imageUrl || product.images[0]?.url,
    })) : [];
  const pairSubtotal = pair.reduce((sum, item) => sum + item.price, 0);
  const pairSavings = campaignFeature && pair.length === 2
    ? getBogoDiscount([{ ...campaignFeature, eligibleVariantIds: featuredVariants.map(({ id }) => id) }], pair, pairSubtotal)
    : 0;
  const pairTotal = pairSubtotal - pairSavings;
  const title = selected?.name ?? t("title");
  const primaryCampaign = selected ?? campaignFeature;
  const campaignHref = (id: string) => `${base}?offer=${encodeURIComponent(id)}`;
  const productHref = (slug: string, variantId?: string) =>
    `/${locale}/products/${slug}${variantId ? `?variant=${encodeURIComponent(variantId)}` : ""}#top`;
  const sortedProducts = [...products].sort((a, b) =>
    Number(featuredByProduct.has(b.id)) - Number(featuredByProduct.has(a.id)));

  function benefitLabel(benefit: VoucherBenefit) {
    if (benefit.scope === "bogo") {
      if (benefit.type === "cheapest_free") return t("bogo");
      return benefit.value === 100 ? t("chooseGift") : t("chooseDiscountedReward", { percent: benefit.value });
    }
    if (benefit.type === "free_shipping") return t("freeShipping");
    if (benefit.scope === "shipping" && benefit.type === "flat_rate") {
      return benefit.carrier?.trim().toLowerCase() === GRAB_CARRIER
        ? t("grabFlatShipping", { amount: money(benefit.value) })
        : t("flatShipping", { amount: money(benefit.value) });
    }
    const amount = benefit.type === "percentage" ? `${benefit.value}%` : money(benefit.value);
    if (benefit.scope === "payment") return t(benefit.paymentMethod === "cod" ? "codOffer" : "qrOffer", { amount });
    return t("save", { amount });
  }

  function campaignTerms(campaign: (typeof campaigns)[number]) {
    if (campaign.reward) return t("rewardPerItem");
    if (campaign.bogo) return t("bogoRule");
    if (campaign.benefit.scope === "payment" || isAutomaticShippingBenefit(campaign.benefit)) return benefitLabel(campaign.benefit);
    return (
      <>
        {campaign.flash && <span className="mr-1 font-medium text-primary">{benefitLabel(campaign.benefit)} ·</span>}
        {t("useCode", { code: campaign.code })}
      </>
    );
  }

  return (
    <>
      <div className="border-b border-primary/10 storefront-blush-gradient">
        <div className={cn("storefront-content py-7 sm:py-9", campaignFeature && "grid items-center gap-5 sm:grid-cols-[1fr_0.9fr] sm:gap-8 lg:gap-14")}>
          <div>
            <h1 className={cn("m-0 text-4xl font-medium text-primary sm:text-5xl", campaignFeature && !selected && "font-sans text-sm sm:text-sm")}>
              {title}
            </h1>
            {!selected && campaignFeature && (
              <h2 className="mt-2 mb-0 max-w-xl text-4xl font-medium text-primary sm:text-5xl">{campaignFeature.name}</h2>
            )}
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-foreground/80 sm:text-base">
              {primaryCampaign ? campaignTerms(primaryCampaign) : t("intro")}
            </p>
            {primaryCampaign?.minimumCartSubtotal != null && primaryCampaign.minimumCartSubtotal > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">{t("minimum", { amount: money(primaryCampaign.minimumCartSubtotal) })}</p>
            )}
            {pairSavings > 0 && (
              <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
                <span className="text-sm text-foreground/80">{t("pairPrice")}{' '}<strong className="text-xl font-semibold text-primary">{money(pairTotal)}</strong></span>
                <del className="text-sm text-muted-foreground">{money(pairSubtotal)}</del>
                <span className="text-xs font-medium text-primary">{t("pairSavings", { amount: money(pairSavings) })}</span>
              </div>
            )}
            {campaignFeature && (
              <div className="mt-4 flex flex-wrap items-start gap-x-4 gap-y-1">
                {pairSavings > 0 && pair[0] && pair[1] && (
                  <PromotionItemsButton items={pair} code={campaignFeature.code} total={pairTotal} />
                )}
                <Link href={selected ? "#promotion-products" : campaignHref(campaignFeature.id)}
                  className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline">
                  {selected ? t("seeProducts") : t("viewOffer")}
                  {selected ? <ArrowDown className="size-4" aria-hidden="true" /> : <ArrowRight className="size-4" aria-hidden="true" />}
                </Link>
              </div>
            )}
          </div>
          {campaignFeature && (
            <div className={cn("grid gap-2 sm:gap-3", featureProducts.length > 1 && "grid-cols-2")}>
              {featureProducts.map(({ id, imageUrl, product }) => {
                const image = product.images[0]?.url || imageUrl;
                return (
                  <Link key={id} href={productHref(product.slug, id)} aria-label={product.name}
                    className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-primary/10 bg-background/65 focus-visible:outline-2 focus-visible:outline-primary sm:aspect-[4/5]">
                    {image ? <Image src={image} alt="" fill sizes="(min-width: 640px) 23vw, 48vw"
                      className="object-cover transition-transform group-hover:scale-[1.03] motion-reduce:transition-none" />
                      : <span className="absolute inset-0 grid place-items-center p-3 text-center text-sm text-primary">{product.name}</span>}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <div className="storefront-content py-6 sm:py-8">
        {campaigns.length ? (
          <>
            <nav aria-label={t("title")} className="-mx-1 mb-4 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:thin]">
              <Link href={base} aria-current={selected ? undefined : "page"}
                className={cn("inline-flex min-h-10 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium", selected ? "border-border hover:bg-muted" : "border-primary bg-primary text-primary-foreground")}>
                {t("all")}
              </Link>
              {campaigns.map(campaign => (
                <Link key={campaign.id} href={campaignHref(campaign.id)} aria-current={selected?.id === campaign.id ? "page" : undefined}
                  className={cn("inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium", selected?.id === campaign.id ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted")}>
                  {campaign.flash && <Zap className="size-4 shrink-0" aria-hidden="true" />}
                  {campaign.name}
                </Link>
              ))}
            </nav>
            <section id="promotion-products" className="scroll-mt-24" aria-labelledby="promotion-products-title">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-3">
                <h2 id="promotion-products-title" className="m-0 font-sans text-lg font-semibold">{t("eligibleProducts")}</h2>
                <span className="text-xs text-muted-foreground">{t("productCount", { count: products.length })}</span>
              </div>
              {products.length ? (
                <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">
                  {sortedProducts.map(product => {
                    const bogoVariant = featuredByProduct.get(product.id);
                    const variants = bogoVariant && featuredVariantIds
                      ? product.variants.filter(({ id }) => featuredVariantIds.includes(id)) : product.variants;
                    const scopedVariant = selected?.reward ? variants[0] : undefined;
                    return (
                      <ProductSelectionCard key={product.id} locale={locale} initialVariantId={scopedVariant?.id}
                        offerLabel={selected?.reward ? benefitLabel(selected.benefit) : undefined}
                        product={getProductSelectionCard({ ...product, variants }, tSelection, { locale, currency, bogoVariants })} />
                    );
                  })}
                </ul>
              ) : <p className="py-4 text-sm text-muted-foreground">{t("noProducts")}</p>}
            </section>
            {!selected && campaigns.some(({ id }) => id !== campaignFeature?.id) && (
              <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {campaigns.filter(({ id }) => id !== campaignFeature?.id).map(campaign => (
                  <Link key={campaign.id} href={campaignHref(campaign.id)}
                    className="group grid content-start gap-2 rounded-xl border border-primary/15 bg-accent/35 p-4 hover:border-primary/35 focus-visible:outline-2 focus-visible:outline-primary sm:p-5">
                    <h2 className="m-0 flex items-start justify-between gap-3 font-sans text-base font-semibold">
                      <span className="flex items-start gap-1.5">
                        {campaign.flash ? <Zap className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" /> : <Tag className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />}
                        {campaign.name}
                      </span>
                      <ArrowRight className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    </h2>
                    <p className="text-sm text-muted-foreground">{campaignTerms(campaign)}</p>
                    {(campaign.minimumCartSubtotal ?? 0) > 0 && <p className="text-xs text-muted-foreground">{t("minimum", { amount: money(campaign.minimumCartSubtotal!) })}</p>}
                  </Link>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="rounded-xl border border-border p-5">
            <p className="mb-3 text-sm text-muted-foreground">{t("empty")}</p>
            <Link href={`/${locale}/collections/all`} className="text-sm font-semibold text-primary underline underline-offset-4">{t("keepShopping")}</Link>
          </div>
        )}
      </div>
    </>
  );
}
