"use client";

import { useState, useRef, useEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { useCartStore, type CartItem } from "@/stores/cart-store";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { cn, formatPrice } from "@/lib/utils";
import { Check, ChevronLeft, ChevronRight, ShoppingCart, X } from "lucide-react";
import { ProductOffersOverview } from "@/components/store/product-offers-overview";
import { ProductDeliveryDetails, ProductExpressDeliveryPill, ProductPurchaseAssurances, useProductPurchaseOffers } from "@/components/store/product-purchase-benefits";
import { ProductRewardPicker } from "@/components/store/product-reward-picker";
import { ProductBogoCarousel } from "@/components/store/product-bogo-carousel";
import { cartDiscoveryQueryOptions } from "@/lib/cart-discovery";
import { recordProductView } from "@/lib/recent-products";
import type { ProductPromotion } from "@/lib/product-promotion";
import { getBogoVariantIds } from "@/lib/voucher/bogo";
import { cartVouchersQueryOptions } from "@/lib/voucher/cart-vouchers";
import { getAutomaticPaymentDiscount } from "@/lib/voucher/payment-discount";
import { isAutomaticShippingBenefit } from "@/lib/voucher/shipping-discount";
import { hasLiveBundlePrices } from "@/lib/auria-product-offers";
import { ProductRatingInline, ProductReviews } from "@/components/storefront/product-reviews";
import palette from "@/components/storefront/product-palette.module.css";
import { useProductActivity, useStorefrontHydration } from "@/components/storefront/product-urgency";
import {
  BundleSelector,
  getOverviewBundle,
  getUpgradeOffer,
  getVariantOffers,
  OfferPrice,
  ProductComparisonSection,
} from "./cro-product-offer";
import { CartDrawer } from "@/components/store/cart-drawer";
import { useCartDrawer } from "@/components/store/cart-drawer-context";
import { DesktopPhotoPreviews, DesktopVideoGallery, ProductGallery, type GalleryVideo } from "./product-gallery";
import { StickyMobileBar, useStickyMobilePurchase } from "./sticky-mobile-bar";
import { QuickOrderForm } from "./quick-order-form";
import type { ReviewPreview } from "./review-preview.server";
import type { ReelProduct } from "@/lib/reels";

type Variant = {
  id: string;
  sku: string;
  name: string;
  price: number;
  comparePrice?: number | null;
  stock: number;
  imageUrl?: string | null;
};

type ProductClientProps = {
  initialVariantId?: string;
  signedIn: boolean;
  quickOrderConfirmationId?: string;
  promotion: ProductPromotion | null;
  reviewPreview?: ReviewPreview;
  currency: string;
  ratingSummary: { total: number; average: number };
  product: {
    id: string;
    name: string;
    slug: string;
    images: { url: string; alt?: string | null }[];
    videos: GalleryVideo[];
    reelProduct: ReelProduct;
    cardHoverImageUrl?: string | null;
    variants: Variant[];
  };
  details: {
    description?: string;
    overview?: string;
    materials?: string;
    care?: string;
  };
};

const galleryPreviews = new Map([
  [
    "https://cdn.dashgo.vn/1791780249750-1791778537441_282073252119084964_8384377736422963477_467ad73096ec199b0d041c644e80994e.jpg",
    "/banners/product-gallery/mieng-dan-nhu-hoa-tron-neutral.webp",
  ],
]);

const emptyCart: CartItem[] = [];
type OfferEvent = "pdp_bundle_selected" | "pdp_atc_clicked" | "cart_upsell_accepted" | "begin_checkout";

const desktopMediaQuery = "(min-width: 64rem)";

function subscribeToDesktop(onChange: () => void) {
  const media = window.matchMedia(desktopMediaQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function getDesktopSnapshot() {
  return window.matchMedia(desktopMediaQuery).matches;
}

export function ProductClient({
  product, details, promotion, currency, ratingSummary, reviewPreview, initialVariantId, signedIn, quickOrderConfirmationId,
}: ProductClientProps) {
  useEffect(() => { recordProductView(product.id); }, [product.id]);
  const locale = useLocale();
  const t = useTranslations("Product");
  const tOffer = useTranslations("ProductOffer");
  const tBenefits = useTranslations("ProductOffer.purchaseBenefits");
  const tPromotions = useTranslations("Promotions");
  const router = useRouter();
  const activePromotion = promotion?.enabled ? promotion : null;
  const cartDrawerEnabled = activePromotion?.cartDrawer ?? false;
  const hydrated = useStorefrontHydration();
  const isDesktop = useSyncExternalStore(subscribeToDesktop, getDesktopSnapshot, () => false);
  const activityQuery = useProductActivity(product.slug);
  const activity = hydrated && !activityQuery.isError ? activityQuery.data : undefined;
  const expressShipping = activity ? activity.expressShipping : activePromotion?.expressShipping;

  const offers = getVariantOffers(product.variants.map((variant) => ({
    ...variant,
    stock: activity?.stock[variant.id] ?? variant.stock,
    price: activity?.prices?.[variant.id] ?? variant.price,
  })));

  const [chosenVariantId, setSelectedVariantId] = useState(initialVariantId);
  const [activeMediaIdx, setActiveMediaIdx] = useState<number>();
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState(0);
  const { source: cartSheetSource, open: openCartDrawer, close: closeCartDrawer } = useCartDrawer();
  const cartSheetOpen = cartSheetSource !== null;
  const [purchaseBenefitsOpen, setPurchaseBenefitsOpen] = useState(false);
  const [quickOrderAddressOpen, setQuickOrderAddressOpen] = useState(false);
  const [cartSheetVariantId, setCartSheetVariantId] = useState<string>();
  const [expiredCampaignEnd, setExpiredCampaignEnd] = useState<string>();
  const purchaseButtonRef = useRef<HTMLButtonElement>(null);
  const shippingDetailsRef = useRef<HTMLDetailsElement>(null);

  const storedItems = useCartStore((state) => state.items);
  const items = hydrated ? storedItems : emptyCart;
  const addItem = useCartStore((state) => state.addItem);
  const removeItem = useCartStore((state) => state.removeItem);
  const syncPrices = useCartStore((state) => state.syncPrices);
  const livePrices = activity?.prices;

  useEffect(() => {
    if (livePrices) syncPrices(livePrices);
  }, [livePrices, syncPrices]);

  const getCartQuantity = (id: string) => items.find((item) => item.variantId === id)?.quantity ?? 0;
  const chosenOffer = offers.find((offer) => offer.id === chosenVariantId);
  const firstAvailableOffer = offers.find((offer) => offer.stock > 0) ?? offers[0];
  const activeBaseOffer = chosenOffer ?? firstAvailableOffer;
  const selectedSize = activeBaseOffer?.size;
  const selectedColor = activeBaseOffer?.color;
  const sizeOffers = offers.filter((offer) => offer.size === selectedSize && offer.color === selectedColor && offer.stock > 0);
  const [lowestUnitPrice, nextLowestUnitPrice] = sizeOffers
    .filter((offer) => offer.perPair !== null)
    .sort((a, b) => (a.perPair ?? Infinity) - (b.perPair ?? Infinity));
  const bestBundleVariant = lowestUnitPrice?.pairCount && lowestUnitPrice.pairCount > 1
    && lowestUnitPrice.perPair !== null && nextLowestUnitPrice?.perPair != null
    && lowestUnitPrice.perPair < nextLowestUnitPrice.perPair
    ? lowestUnitPrice : undefined;
  const suggestedBundle = sizeOffers.find((offer) => offer.pairCount === 2 && (offer.savings > 0 || offer.size !== null));
  const preferredOffer = bestBundleVariant ?? suggestedBundle;
  const selectedVariant = chosenOffer ?? preferredOffer ?? firstAvailableOffer;
  const purchaseOffers = useProductPurchaseOffers(product.id, selectedVariant?.id);
  const cartQuantity = selectedVariant ? getCartQuantity(selectedVariant.id) : 0;
  const isOutOfStock = !selectedVariant || selectedVariant.stock <= 0;
  const showViewBag = Boolean(cartQuantity && selectedVariant && (!cartDrawerEnabled || cartQuantity >= selectedVariant.stock));
  let previewCart: readonly Pick<CartItem, "variantId" | "quantity">[] = items;
  if (!cartSheetOpen && selectedVariant && !isOutOfStock && !showViewBag) {
    previewCart = cartQuantity > 0
      ? items.map(({ variantId, quantity }) => ({
        variantId,
        quantity: variantId === selectedVariant.id ? quantity + 1 : quantity,
      }))
      : [...items, { variantId: selectedVariant.id, quantity: 1 }];
  }
  // Use the same cart keys the drawer will read on open.
  useQuery({
    ...cartVouchersQueryOptions(previewCart.map(({ variantId }) => variantId)),
    enabled: hydrated && previewCart.length > 0,
    refetchInterval: false,
    notifyOnChangeProps: [],
  });
  useQuery({
    ...cartDiscoveryQueryOptions(previewCart),
    enabled: hydrated && cartDrawerEnabled && previewCart.length > 0,
    notifyOnChangeProps: [],
  });
  const purchaseLabel = showViewBag ? t("viewBag") : isOutOfStock ? t("outOfStock") : t("addToBag");
  const purchaseDisabled = isOutOfStock && !showViewBag;
  const priceText = selectedVariant ? formatPrice(selectedVariant.price, locale, currency) : "";
  const qrSavings = selectedVariant && !isOutOfStock
    ? getAutomaticPaymentDiscount(purchaseOffers.paymentOffers, { method: "online", subtotal: selectedVariant.price })
    : 0;
  const qrPriceText = selectedVariant && qrSavings > 0
    ? formatPrice(selectedVariant.price - qrSavings, locale, currency)
    : undefined;
  const purchaseText = purchaseDisabled || showViewBag ? purchaseLabel
    : `${purchaseLabel} · ${priceText}`;
  const mobilePurchaseEnabled = activePromotion?.stickyBar ?? true;
  const showMobilePurchase = useStickyMobilePurchase(purchaseButtonRef, mobilePurchaseEnabled && !isDesktop && Boolean(selectedVariant));

  const galleryImages = [...product.images];
  for (const variant of product.variants) {
    if (variant.imageUrl && !galleryImages.some((image) => image.url === variant.imageUrl)) {
      galleryImages.push({ url: variant.imageUrl });
    }
  }
  const leadPhoto = activePromotion?.galleryLeadImage ? product.images[activePromotion.galleryLeadImage - 1] : undefined;
  const leadIndex = galleryImages.findIndex((image) => image.url === leadPhoto?.url);
  if (leadIndex > 0) galleryImages.unshift(...galleryImages.splice(leadIndex, 1));

  const secondaryIndex = galleryImages.findIndex((image) => image.url === product.cardHoverImageUrl);
  if (secondaryIndex > 1) galleryImages.splice(1, 0, ...galleryImages.splice(secondaryIndex, 1));
  const previews = galleryImages.map((image) => ({ ...image, url: galleryPreviews.get(image.url) ?? image.url }));
  const featuredImage = product.images[0];
  const otherImages = product.images.filter(({ url }) => url !== featuredImage?.url);
  const secondaryImage = otherImages.find(({ url }) => url === product.cardHoverImageUrl) ?? otherImages[0];
  const collagePhotos = [featuredImage, secondaryImage].flatMap((image) => image ? [{
    ...image,
    index: galleryImages.findIndex(({ url }) => url === image.url),
  }] : []);
  const lightboxCount = galleryImages.length;

  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightboxOpen(false);
      if (event.key === "ArrowLeft") setLightboxIdx((index) => (index + lightboxCount - 1) % lightboxCount);
      if (event.key === "ArrowRight") setLightboxIdx((index) => (index + 1) % lightboxCount);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lightboxOpen, lightboxCount]);

  const cartSheetVariant = offers.find((offer) => offer.id === cartSheetVariantId);
  const cartUpgradeOffer = activePromotion?.bundleUpgrade && cartSheetVariant && getCartQuantity(cartSheetVariant.id) > 0
    ? getUpgradeOffer(offers, cartSheetVariant, getCartQuantity)
    : undefined;
  const cartSubtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const cartSavings = items.reduce((sum, item) => {
    const offer = offers.find((variant) => variant.id === item.variantId);
    return offer?.pairCount && offer.referencePrice !== null
      ? sum + Math.max(0, offer.referencePrice - item.price) * item.quantity
      : sum;
  }, 0);
  const campaign = activePromotion && activity?.campaign?.endsAt !== expiredCampaignEnd ? activity?.campaign : null;
  const linkedOffer = purchaseOffers.coupons.find(({ code, endsAt }) =>
    code === campaign?.code && endsAt === campaign.endsAt
  );
  const giftName = activePromotion?.threePairIncludedGift;
  const giftQuantity = giftName
    ? offers.reduce((sum, offer) => sum + (offer.pairCount === 3 ? getCartQuantity(offer.id) : 0), 0)
    : 0;
  const bogoVariantIds = purchaseOffers.bogoOffer ? getBogoVariantIds(purchaseOffers.bogoOffer.benefit) : undefined;
  const bundlePerks: Record<string, string> = {};
  for (const offer of offers) {
    const offerPerks: string[] = [];
    if (purchaseOffers.bogoOffer && (!bogoVariantIds || bogoVariantIds.includes(offer.id))) {
      offerPerks.push(tPromotions("bogo"));
    }
    if (giftName && offer.pairCount === 3) {
      offerPerks.push(tOffer("giftIncluded", { name: giftName }));
    }
    if (offerPerks.length > 0) bundlePerks[offer.id] = offerPerks.join(" · ");
  }
  const cartUpgradePerk = cartUpgradeOffer && [
    bundlePerks[cartUpgradeOffer.id],
    campaign?.isFreeShipping && cartUpgradeOffer.price >= (campaign.minimumCartSubtotal ?? 0)
      ? tOffer("shippingWithCode", { code: campaign.code }) : undefined,
  ].filter(Boolean).join(" · ");

  const displayStock = selectedVariant && (hasLiveBundlePrices(product.slug)
    ? selectedVariant.stock
    : activity?.stock[selectedVariant.id]);
  const lowStockNote = displayStock !== undefined && displayStock > 0 && displayStock <= (activePromotion?.lowStockThreshold ?? 15)
    ? tOffer(selectedVariant?.pairCount ? "stockNote" : "availableStock", { count: displayStock })
    : undefined;
  const showOffersOverview = activePromotion && activePromotion.offerSpotlight !== false;
  const shippingMinimums = purchaseOffers.coupons
    .filter(({ benefit }) => benefit.type === "free_shipping")
    .map(({ minimumCartSubtotal }) => minimumCartSubtotal ?? 0);
  const overviewBundle = showOffersOverview && selectedVariant
    ? getOverviewBundle(offers, selectedVariant, getCartQuantity, activePromotion.buyXGetY, giftName)
    : undefined;
  const productInCart = items.some((item) => item.quantity > 0 &&
    (item.productSlug === product.slug || product.variants.some(({ id }) => id === item.variantId)));

  function trackOffer(event: OfferEvent, fields: Record<string, unknown>) {
    (window.dataLayer ??= []).push({ event, product_id: product.id, product_slug: product.slug, currency, ...fields });
  }

  function selectVariant(variantId: string) {
    setSelectedVariantId(variantId);
    const offer = offers.find((variant) => variant.id === variantId);
    if (offer?.imageUrl && (offer.pairCount === null || offer.size)) {
      const index = galleryImages.findIndex((image) => image.url === offer.imageUrl);
      if (index >= 0) setActiveMediaIdx(product.videos.length + index);
    }
    trackOffer("pdp_bundle_selected", { variant_id: variantId, pairs: offer?.pairCount, value: offer?.price });
  }

  function createCartItem(variant: Variant): CartItem {
    return {
      variantId: variant.id,
      productName: product.name,
      variantName: variant.name,
      sku: variant.sku,
      price: variant.price,
      quantity: 1,
      image: variant.imageUrl || galleryImages[0]?.url,
      productSlug: product.slug,
    };
  }

  function openCart(variantId: string) {
    if (cartDrawerEnabled) {
      setCartSheetVariantId(variantId);
      openCartDrawer("product");
    } else {
      router.push(`/${locale}/checkout`);
    }
  }

  function handlePurchase() {
    if (!selectedVariant) return;
    const currentQuantity = useCartStore.getState().items.find((item) => item.variantId === selectedVariant.id)?.quantity ?? 0;
    if (currentQuantity && (!cartDrawerEnabled || currentQuantity >= selectedVariant.stock)) {
      openCart(selectedVariant.id);
      return;
    }
    if (currentQuantity >= selectedVariant.stock) return;
    addItem(createCartItem(selectedVariant));
    setSelectedVariantId(selectedVariant.id);
    trackOffer("pdp_atc_clicked", { variant_id: selectedVariant.id, pairs: selectedVariant.pairCount, value: selectedVariant.price });
    if (cartDrawerEnabled) openCart(selectedVariant.id);
  }

  function handleUpgradeCartBundle() {
    if (!cartSheetVariant || !cartUpgradeOffer) return;
    const upgraded = useCartStore.getState().replaceOne(
      cartSheetVariant.id,
      createCartItem(cartUpgradeOffer),
      cartUpgradeOffer.stock,
    );
    if (!upgraded) return;
    setSelectedVariantId(cartUpgradeOffer.id);
    setCartSheetVariantId(cartUpgradeOffer.id);
    trackOffer("cart_upsell_accepted", {
      from_variant_id: cartSheetVariant.id,
      variant_id: cartUpgradeOffer.id,
      value: cartUpgradeOffer.price,
    });
  }

  function changeDrawerQuantity(variantId: string, delta: number) {
    const variant = offers.find((offer) => offer.id === variantId);
    if (!variant) return;
    const cart = useCartStore.getState();
    const quantity = cart.items.find((item) => item.variantId === variantId)?.quantity ?? 0;
    const nextQuantity = quantity + delta;
    if (!quantity || (delta > 0 && nextQuantity > variant.stock)) return;
    if (nextQuantity > 0) cart.updateQuantity(variantId, nextQuantity);
    else cart.removeItem(variantId);
  }

  function handleCheckout() {
    trackOffer("begin_checkout", { value: cartSubtotal, items: items.map((item) => ({ item_id: item.variantId, price: item.price, quantity: item.quantity })) });
    closeCartDrawer();
    router.push(`/${locale}/checkout`);
  }

  const detailsHeading = "flex cursor-pointer list-none items-center justify-between gap-3 text-[0.9375rem] font-semibold leading-6 text-foreground [&::-webkit-details-marker]:hidden";
  const detailsIndicator = (
    <span aria-hidden="true" className="text-muted-foreground">
      <span className="group-open:hidden">+</span>
      <span className="hidden group-open:inline">−</span>
    </span>
  );
  const detailsSections = [
    { key: "highlights", content: details.overview },
    { key: "productDescription", content: details.description },
  ] as const;
  const hasVideo = product.videos.length > 0;
  const desktopWithVideo = isDesktop && hasVideo;
  const playbackSuspended = lightboxOpen || cartSheetOpen || purchaseBenefitsOpen || quickOrderAddressOpen;

  function openPhoto(index: number) {
    setLightboxIdx(index);
    setLightboxOpen(true);
  }

  const mediaGallery = (
    <div className={palette.productMedia}>
      <ProductGallery
        images={previews}
        videos={product.videos}
        reelProduct={product.reelProduct}
        name={product.name}
        isDesktop={isDesktop}
        index={activeMediaIdx}
        onIndexChange={setActiveMediaIdx}
        playbackSuspended={playbackSuspended}
        onZoom={openPhoto}
      />
    </div>
  );

  const offerDetails = (
    <>
      {!isOutOfStock && purchaseOffers.offers.isPending && (
        <div role="status" className="flex min-h-9 justify-between gap-2 border-t border-border px-1 py-2 motion-safe:animate-pulse">
          <span className="sr-only">{tBenefits("loadingOffers")}</span>
          <span aria-hidden="true" className="h-4 w-20 rounded bg-muted" />
          <span aria-hidden="true" className="h-5 w-28 rounded bg-muted" />
        </div>
      )}
      {!isOutOfStock && purchaseOffers.offers.isError && (
        <div role="status" className={cn(palette.promotionCard, palette.promotionRow, "flex-wrap justify-between gap-2 text-xs text-muted-foreground")}>
          <p className="m-0">{tBenefits("offersUnavailable")}</p>
          <Button variant="outline" size="xs" onClick={() => void purchaseOffers.offers.refetch()} disabled={purchaseOffers.offers.isFetching}>
            {tBenefits("retry")}
          </Button>
        </div>
      )}
      {showOffersOverview && (
        <ProductOffersOverview
          currency={currency}
          cartSubtotal={cartSubtotal}
          productInCart={productInCart}
          selection={selectedVariant && selectedVariant.stock > cartQuantity ? {
            price: selectedVariant.price,
            isBundle: (selectedVariant.pairCount ?? 0) > 1,
          } : undefined}
          coupons={purchaseOffers.coupons.filter(({ benefit }) => !isAutomaticShippingBenefit(benefit))}
          bundle={overviewBundle ? {
            ...overviewBundle,
            select: () => selectVariant(overviewBundle.id),
          } : undefined}
          cue={activePromotion.purchaseCue}
          countdown={linkedOffer ? { code: linkedOffer.code, endsAt: linkedOffer.endsAt, onExpire: setExpiredCampaignEnd } : undefined}
        />
      )}
    </>
  );
  const deliveryDetails = {
    express: expressShipping,
    returnPolicy: activePromotion?.returnPolicy,
    onShowPolicy: () => {
      if (shippingDetailsRef.current) shippingDetailsRef.current.open = true;
    },
    open: purchaseBenefitsOpen,
    onOpenChange: setPurchaseBenefitsOpen,
  };
  const cartAction = (
    <Button
      ref={purchaseButtonRef}
      type="button"
      variant="outline"
      size="sm"
      onClick={handlePurchase}
      disabled={purchaseDisabled}
      className="h-auto min-h-11 w-full gap-2 rounded-[10px] border-primary bg-white px-3 py-2 text-center text-sm font-semibold tracking-normal hover:bg-[#fdf6f8]"
    >
      <ShoppingCart className="size-4 shrink-0" aria-hidden="true" />
      {purchaseLabel}
    </Button>
  );

  const buyBox = (
    <div className={cn(
      palette.buyBox,
      "flex min-w-0 flex-col max-lg:bg-[#faf8f6]",
      desktopWithVideo ? "gap-3 py-3" : "gap-3 p-3 sm:p-4 lg:gap-4",
    )} data-pdp-buy-box>
      <div className="flex min-w-0 flex-col gap-2 lg:gap-2.5">
        <div className="flex flex-col gap-1.5">
          {expressShipping && !isOutOfStock && <ProductExpressDeliveryPill area={expressShipping.area} />}
          <h1 className="m-0 font-sans text-[1.375rem] leading-[1.3] font-medium text-balance text-foreground lg:text-2xl lg:leading-[1.3]">
            {product.name}
          </h1>
        </div>
        <ProductRatingInline
          productId={product.id}
          initialSummary={ratingSummary}
          preview={reviewPreview?.reviewData.summary}
          sold={activity?.sold}
          previewSold={reviewPreview?.sold}
        />
        {selectedVariant && (
          <div className="mt-1 text-left" role="status" aria-atomic="true" data-pdp-price>
            <OfferPrice offer={selectedVariant} locale={locale} currency={currency} />
          </div>
        )}
        {activePromotion?.benefits?.length ? (
          <ul className="m-0 mt-1 flex flex-wrap gap-1.5 border-t border-border pt-3">
            {activePromotion.benefits.map((benefit, index) => (
              <li key={`${benefit}-${index}`} className="inline-flex min-h-7 items-center gap-1.5 rounded-[0.4rem] border border-border bg-muted/55 px-2 py-1 text-xs text-foreground">
                <Check className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.8} aria-hidden="true" />
                {benefit}
              </li>
            ))}
          </ul>
        ) : activePromotion?.intro && <p className="m-0 mt-1 border-t border-border pt-3 text-sm text-muted-foreground">{activePromotion.intro}</p>}
      </div>

      <div id="product-purchase" className="flex scroll-mt-32 flex-col gap-3">
        {lowStockNote && (
          <p className="flex items-center gap-1.5 text-xs text-[#8A243B]">
            <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
            {lowStockNote}
          </p>
        )}
        {offers.length > 1 && (
          <BundleSelector
            variants={offers}
            selectedVariantId={selectedVariant?.id ?? ""}
            onSelect={selectVariant}
            locale={locale}
            currency={currency}
            bestVariantId={bestBundleVariant?.id}
            suggestedVariantId={suggestedBundle?.id}
            perks={bundlePerks}
            shippingMinimum={shippingMinimums.length ? Math.min(...shippingMinimums) : undefined}
          />
        )}
        {offers.length === 1 && <p className="text-sm text-muted-foreground">{offers[0].name}</p>}
        {selectedVariant ? (
          <QuickOrderForm
            item={createCartItem(selectedVariant)}
            productSlug={product.slug}
            stock={selectedVariant.stock}
            currency={currency}
            signedIn={signedIn}
            confirmationId={quickOrderConfirmationId}
            cartAction={cartAction}
            offerDetails={offerDetails}
            deliveryDetails={deliveryDetails}
            addressOpen={quickOrderAddressOpen}
            onAddressOpenChange={setQuickOrderAddressOpen}
          />
        ) : <>{cartAction}{offerDetails}<ProductDeliveryDetails {...deliveryDetails} /><ProductPurchaseAssurances {...deliveryDetails} /></>}
        {selectedVariant && purchaseOffers.bogoOffer && !isOutOfStock && (
          <ProductBogoCarousel key={`${purchaseOffers.bogoOffer.id}:${selectedVariant.id}`}
            offerId={purchaseOffers.bogoOffer.id} code={purchaseOffers.bogoOffer.code} endsAt={purchaseOffers.bogoOffer.endsAt}
            trigger={{ ...createCartItem(selectedVariant), productSlug: product.slug }}
            triggerStock={selectedVariant.stock}
            minimum={purchaseOffers.bogoOffer.minimumCartSubtotal} currency={currency} />
        )}
        {selectedVariant && !isOutOfStock && purchaseOffers.rewardOffers.map(offer => (
          <ProductRewardPicker key={`${offer.id}:${selectedVariant.id}`} offer={offer} currency={currency}
            trigger={{ ...createCartItem(selectedVariant), productSlug: product.slug }} />
        ))}
      </div>
    </div>
  );
  const productDetails = (
    <div className={cn(palette.productDetails, "flex min-w-0 flex-col gap-5 pb-8")}>
      <div className="divide-y divide-border border-t border-border">
        {detailsSections.map(({ key, content }) => content && (
          <details open={isDesktop} className="group py-5" key={key}>
            <summary className={detailsHeading}>{tOffer(key)}{detailsIndicator}</summary>
            <div className={palette.detailCopy} dangerouslySetInnerHTML={{ __html: content }} />
          </details>
        ))}
        {(details.materials || details.care) && (
          <details open={isDesktop} className="group py-5">
            <summary className={detailsHeading}>{tOffer("materialsAndCare")}{detailsIndicator}</summary>
            <div className={palette.detailCopy}>
              {details.materials && (
                <section>
                  <h3>{tOffer("materials")}</h3>
                  <div dangerouslySetInnerHTML={{ __html: details.materials }} />
                </section>
              )}
              {details.care && (
                <section>
                  <h3>{tOffer("care")}</h3>
                  <div dangerouslySetInnerHTML={{ __html: details.care }} />
                </section>
              )}
            </div>
          </details>
        )}
        <details open={isDesktop} ref={shippingDetailsRef} id="product-shipping" className="group scroll-mt-20 py-5">
          <summary className={detailsHeading}>{tOffer("shippingAndReturns")}{detailsIndicator}</summary>
          <div className={palette.detailCopy}>
            <p>{tOffer("shippingAtCheckout")}</p>
            <p className="whitespace-pre-line">{activePromotion?.returnPolicy || tOffer("defaultReturnPolicy")}</p>
          </div>
        </details>
      </div>
    </div>
  );

  return (
    <div className="flex w-full flex-col">
      {desktopWithVideo && (
        <div className="storefront-blush-gradient" data-pdp-featured-hero>
          <div className={cn("storefront-content", palette.productGrid, palette.productHeroGrid, collagePhotos.length > 0 && palette.productHeroWithPhotos)}>
            <div className={palette.productVideo}>
              <div className="absolute inset-0 flex">
                <DesktopVideoGallery videos={product.videos} fallbackPoster={previews[0]?.url} playbackSuspended={playbackSuspended} />
                {collagePhotos.length > 0 && <DesktopPhotoPreviews photos={collagePhotos} onZoom={openPhoto} />}
              </div>
            </div>
            {buyBox}
          </div>
        </div>
      )}

      <div className={cn("storefront-content", palette.productGrid, palette.productLayout, desktopWithVideo && "mt-5")}>
        {mediaGallery}
        <div className={palette.productInfo}>
          {!desktopWithVideo && buyBox}
          {productDetails}
        </div>
        {activePromotion?.comparison && (
          <div className={palette.productComparison}>
            <ProductComparisonSection comparison={activePromotion.comparison} />
          </div>
        )}
        <div className={palette.productReviews}>
          <ProductReviews productId={product.id} productName={product.name} preview={reviewPreview?.reviewData} />
        </div>
      </div>

      {showMobilePurchase && selectedVariant && !playbackSuspended && (
        <StickyMobileBar
          selection={selectedVariant.pairCount
            ? tOffer("bundleQuantity", { count: selectedVariant.pairCount }) : selectedVariant.name}
          qrPrice={qrPriceText}
          label={purchaseText}
          disabled={purchaseDisabled}
          onBuy={handlePurchase}
        />
      )}

      {cartDrawerEnabled && (
        <CartDrawer
          open={cartSheetSource === "product"}
          onOpenChange={(open) => { if (!open) closeCartDrawer(); }}
          items={items}
          offers={offers}
          productSlug={product.slug}
          currency={currency}
          subtotal={cartSubtotal}
          savings={cartSavings}
          fromOffer={cartSheetVariant}
          upgradeOffer={cartUpgradeOffer}
          upgradePerk={cartUpgradePerk}
          gift={giftName && giftQuantity ? { name: giftName, quantity: giftQuantity } : undefined}
          onUpgrade={handleUpgradeCartBundle}
          onCheckout={handleCheckout}
          onQuantityChange={changeDrawerQuantity}
          onRemove={removeItem}
        />
      )}

      {lightboxOpen && lightboxCount > 0 && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background/95 backdrop-blur-sm animate-in fade-in duration-200">
          <button
            onClick={() => setLightboxOpen(false)}
            className="absolute right-6 top-6 z-[110] flex h-12 w-12 items-center justify-center rounded-full bg-background/50 text-foreground hover:bg-background transition-colors"
            aria-label={tOffer("closeGallery")}
          >
            <X className="h-6 w-6" />
          </button>

          {lightboxCount > 1 && (
            <button
              onClick={() => setLightboxIdx((prev) => (prev === 0 ? lightboxCount - 1 : prev - 1))}
              className="absolute left-6 top-1/2 z-[110] flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-background/50 text-foreground hover:bg-background transition-colors"
              aria-label={tOffer("previousPhoto")}
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}

          {lightboxCount > 1 && (
            <button
              onClick={() => setLightboxIdx((prev) => (prev === lightboxCount - 1 ? 0 : prev + 1))}
              className="absolute right-6 top-1/2 z-[110] flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-background/50 text-foreground hover:bg-background transition-colors"
              aria-label={tOffer("nextPhoto")}
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          )}

          <div className="relative flex h-full max-h-[90vh] w-full max-w-[90vw] items-center justify-center">
            {galleryImages[lightboxIdx] && (
              <Image
                src={galleryImages[lightboxIdx].url}
                alt={galleryImages[lightboxIdx].alt || product.name}
                fill
                className="object-contain"
              sizes="90vw"
                priority
              />
            )}
          </div>
          
          <div className="absolute bottom-6 left-1/2 flex w-max max-w-[90vw] -translate-x-1/2 flex-wrap justify-center gap-2">
            {galleryImages.map((_, idx) => (
              <button
                key={idx}
                onClick={() => setLightboxIdx(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 ${lightboxIdx === idx ? "w-8 bg-foreground" : "w-2 bg-foreground/30 hover:bg-foreground/60"}`}
                aria-label={tOffer("showPhoto", { index: idx + 1 })}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
