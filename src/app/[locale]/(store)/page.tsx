import type { Metadata, ResolvingMetadata } from "next"
import { getLocale, getTranslations } from "next-intl/server"
import { StaticHero } from "@/components/storefront/static-hero"
import { HomepageSectionNav } from "@/components/storefront/homepage-section-nav"
import { AuriaBareSpotlight } from "@/components/storefront/auria-bare-spotlight"
import { HomepageRetailers } from "@/components/storefront/homepage-media"
import { DeferredHomepageVideos } from "@/components/storefront/deferred-homepage-videos"
import { CollectionExplorer } from "@/components/storefront/collection-explorer"
import { Suspense } from "react"
import { FeaturedProducts, FeaturedProductsSkeleton } from "@/components/storefront/featured-products"
import { homepageHeroImage } from "@/lib/homepage-hero-image"
import { getHomepageReelThumbnails, getHomepageVideoPreviews } from "@/lib/homepage-video-feed"
import { getStoreSettings } from "@/lib/store-settings"
import { storefrontAlternates, storefrontSiteUrl } from "@/lib/storefront-seo"
import styles from "./homepage-sections.module.css"

export async function generateMetadata(
  { params }: { params: Promise<{ locale: string }> },
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const { locale } = await params
  const [{ openGraph }, settings, t] = await Promise.all([
    parent,
    getStoreSettings(),
    getTranslations({ locale, namespace: "Homepage" }),
  ])
  const isDefaultLocale = locale === settings.defaultLocale
  const title = (isDefaultLocale && settings.seoTitle?.trim()) || t("seoTitle")
  const description = (isDefaultLocale && settings.seoDescription?.trim()) || t("seoDescription")
  const alternates = storefrontAlternates(locale)
  const heroImage = {
    url: `${storefrontSiteUrl}${homepageHeroImage.src}`,
    width: homepageHeroImage.width,
    height: homepageHeroImage.height,
    alt: t("heroImageAlt"),
  }

  return {
    title: { absolute: title },
    description,
    alternates,
    openGraph: {
      ...openGraph,
      title,
      description,
      url: alternates.canonical,
      images: [heroImage, ...(openGraph?.images ?? [])],
    },
    twitter: { card: "summary_large_image", title, description, images: [heroImage] },
  }
}

export default async function StorefrontPage() {
  const locale = await getLocale()
  const thumbnails = getHomepageReelThumbnails(locale).catch((error: unknown) => {
    console.error("[HOMEPAGE_REEL_THUMBNAILS]", error)
    return []
  })
  const mobilePreviews = getHomepageVideoPreviews(locale).catch((error: unknown) => {
    console.error("[HOMEPAGE_REEL_PREVIEWS]", error)
    return null
  })

  return (
    <div data-storefront-homepage className={`${styles.page} bg-[#fbf8f3]`}>
      <DeferredHomepageVideos locale={locale} thumbnails={thumbnails} mobilePreviews={mobilePreviews} />
      <div
        id="home-hero"
        data-homepage-section="hero"
        tabIndex={-1}
        className={`${styles.firstScreen} outline-none`}
      >
        <StaticHero />
        <Suspense fallback={null}>
          <HomepageRetailers locale={locale} />
        </Suspense>
      </div>
      <div id="home-shopping" data-homepage-section>
        <Suspense fallback={<FeaturedProductsSkeleton />}>
          <FeaturedProducts locale={locale} />
        </Suspense>
      </div>
      <div id="home-collections" data-homepage-section tabIndex={-1} className="outline-none">
        <CollectionExplorer locale={locale} />
      </div>
      <div id="home-spotlight" data-homepage-section tabIndex={-1} className="outline-none">
        <AuriaBareSpotlight locale={locale} />
      </div>
      <HomepageSectionNav />
    </div>
  )
}
