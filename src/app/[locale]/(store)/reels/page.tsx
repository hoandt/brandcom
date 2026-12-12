import type { Metadata, Viewport } from "next";
import { getTranslations } from "next-intl/server";
import { ReelsViewer } from "@/components/storefront/reels-viewer";
import { storefrontAlternates } from "@/lib/storefront-seo";

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ reel?: string | string[] }> };

export const viewport: Viewport = { viewportFit: "cover", themeColor: "#140f13" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "ReelsPage" });
  const alternates = storefrontAlternates(locale, "/reels");
  return {
    title: t("title"),
    description: t("description"),
    alternates,
    openGraph: {
      title: t("title"),
      description: t("description"),
      url: alternates.canonical,
    },
  };
}

export default async function ReelsPage({ params, searchParams }: Props) {
  const [{ locale }, { reel }] = await Promise.all([params, searchParams]);
  const initialReel = typeof reel === "string" && /^[\da-f]{64}$/.test(reel) ? reel : undefined;
  return <ReelsViewer locale={locale} initialReel={initialReel} />;
}
