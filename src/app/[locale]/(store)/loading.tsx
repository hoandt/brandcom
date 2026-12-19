"use client";

import { Loader2 } from "lucide-react";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { HomepageReelsHeader } from "@/components/storefront/homepage-reels-header";
import { isProductDetailsPath } from "@/components/storefront/product-urgency";
import { ReelsViewerSkeleton, VideoCarouselSkeleton } from "@/components/storefront/reels-loading";
import { Skeleton } from "@/components/ui/skeleton";
import { ProductPageSkeleton } from "./products/[slug]/product-page-skeleton";

export default function Loading() {
  const pathname = usePathname();
  const locale = useLocale();
  const t = useTranslations("Product");

  if (isProductDetailsPath(pathname)) {
    return <ProductPageSkeleton label={t("loading")} />;
  }

  if (pathname === `/${locale}/reels`) {
    return <ReelsViewerSkeleton mode="standalone" />;
  }

  if (pathname === "/" || pathname === `/${locale}`) {
    return (
      <>
        <div className="flex flex-col md:h-dvh">
          <HomepageReelsHeader loading />
          <div className="hidden min-h-0 flex-1 md:block">
            <ReelsViewerSkeleton />
          </div>
          <div className="border-b border-border/40 bg-linear-to-br from-[#fdf2f2] to-[#fae8e8] md:hidden">
            <VideoCarouselSkeleton />
          </div>
        </div>
        <div className="md:hidden">
          <div aria-hidden className="border-b border-border/40 bg-[#fff7f7]">
            <Skeleton className="aspect-6/5 rounded-none bg-[#f2dce3] motion-reduce:animate-none sm:aspect-2/1" />
            <div className="space-y-4 px-6 py-7">
              <Skeleton className="h-3 w-32 bg-primary/10 motion-reduce:animate-none" />
              <Skeleton className="h-10 w-3/4 bg-primary/10 motion-reduce:animate-none" />
              <Skeleton className="h-10 w-2/3 bg-primary/10 motion-reduce:animate-none" />
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="flex h-[50vh] w-full items-center justify-center">
      <div className="flex flex-col items-center gap-4 text-muted-foreground">
        <Loader2 className="h-8 w-8 animate-spin" />
        <p className="text-sm font-heading uppercase tracking-widest">Loading...</p>
      </div>
    </div>
  );
}
