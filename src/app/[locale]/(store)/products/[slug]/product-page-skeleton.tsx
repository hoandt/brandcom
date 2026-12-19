import { Skeleton } from "@/components/ui/skeleton";
import palette from "@/components/storefront/product-palette.module.css";
import { cn } from "@/lib/utils";
import gallery from "./product-gallery.module.css";

const placeholder = "animate-none bg-primary/10";

export function ProductPageSkeleton({ label }: { label: string }) {
  return (
    <div className={cn(palette.theme, palette.quiet, "min-h-screen bg-background pb-32 lg:pb-0")} data-pdp-loading>
      <p role="status" className="sr-only">{label}</p>
      <div
        aria-hidden="true"
        className={cn("storefront-content motion-safe:animate-pulse motion-safe:[animation-duration:2.6s]", palette.productGrid, palette.productLayout)}
      >
        <div className={cn(palette.productMedia, gallery.withRail, "min-w-0 lg:pt-4")}>
          <Skeleton className={cn(gallery.preview, gallery.mediaBorder, gallery.photoPreview, "relative w-full animate-none bg-primary/5")}>
            <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-primary/10 px-3 py-2">
              <span className="h-1.5 w-3 rounded-full bg-white/80" />
              <span className="size-1.5 rounded-full bg-white/60" />
              <span className="size-1.5 rounded-full bg-white/60" />
            </div>
          </Skeleton>
          <div className={cn("mt-2 min-w-0", gallery.rail)}>
            <div className={cn("flex gap-2 overflow-hidden py-0.5", gallery.thumbnails)}>
              {Array.from({ length: 6 }, (_, index) => (
                <Skeleton key={index} className="h-14 w-[4.5rem] shrink-0 animate-none rounded-lg border border-primary/10 bg-primary/5 sm:size-16 lg:aspect-[3/4] lg:h-auto lg:w-full" />
              ))}
            </div>
          </div>
        </div>

        <div className={palette.productInfo}>
          <div className={cn(palette.buyBox, "grid min-w-0 gap-3 p-3 max-lg:storefront-blush-gradient sm:p-4 lg:gap-4")}>
            <div className="grid gap-2.5">
              <Skeleton className={cn(placeholder, "h-7 w-4/5")} />
              <div className="flex h-6 items-center gap-2.5">
                <Skeleton className={cn(placeholder, "h-3.5 w-32")} />
                <Skeleton className={cn(placeholder, "h-3.5 w-20")} />
              </div>
              <Skeleton className={cn(placeholder, "h-9 w-36")} />
            </div>
            <div className="grid gap-2 lg:gap-3">
              <Skeleton className={cn(placeholder, "h-4 w-16")} />
              <div className="flex gap-2">
                <Skeleton className={cn(placeholder, "size-11 rounded-lg")} />
                <Skeleton className={cn(placeholder, "size-11 rounded-lg")} />
              </div>
              <div className="grid grid-cols-3 gap-1.5 lg:grid-cols-2 lg:gap-3">
                {Array.from({ length: 3 }, (_, index) => (
                  <div key={index} className="flex min-w-0 flex-col items-center gap-2 rounded-lg border border-primary/15 bg-primary/3 px-2 py-3 last:lg:hidden lg:py-5">
                    <Skeleton className={cn(placeholder, "h-3 w-10 max-w-full")} />
                    <Skeleton className={cn(placeholder, "h-5 w-20 max-w-full")} />
                    <Skeleton className={cn(placeholder, "h-2.5 w-12 max-w-full")} />
                  </div>
                ))}
              </div>
              <Skeleton className="h-12 w-full animate-none rounded-lg bg-primary/15" />
              <div className={cn(palette.promotionCard, "divide-y divide-border")}>
                {Array.from({ length: 2 }, (_, index) => (
                  <div key={index} className={cn(palette.promotionRow, "justify-between gap-4")}>
                    <Skeleton className={cn(placeholder, "h-4 w-20")} />
                    <Skeleton className={cn(placeholder, "h-5 w-28")} />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className={cn(palette.productDetails, "grid gap-4 border-t border-border pt-4 pb-8")}>
            <Skeleton className={cn(placeholder, "mx-auto h-4 w-2/3")} />
            <Skeleton className={cn(placeholder, "h-4 w-36")} />
            <Skeleton className={cn(placeholder, "h-3.5 w-4/5")} />
          </div>
        </div>
      </div>

      <div aria-hidden="true" className="storefront-content grid gap-3 border-t border-border py-6 motion-safe:animate-pulse sm:py-8">
        <Skeleton className={cn(placeholder, "h-6 w-44")} />
        <Skeleton className={cn(placeholder, "h-5 w-52 max-w-full")} />
        <div className="grid gap-1.5 border-t border-border pt-3">
          <Skeleton className={cn(placeholder, "h-4 w-1/2")} />
          <Skeleton className={cn(placeholder, "h-3.5 w-5/6")} />
        </div>
      </div>
    </div>
  );
}
