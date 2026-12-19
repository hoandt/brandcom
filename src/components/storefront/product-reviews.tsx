"use client";

import { useState, type MouseEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, CheckCircle2, ChevronDown, Pencil, Star, ThumbsUp } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatSalesCount } from "@/lib/utils";
import { useStorefrontHydration } from "./product-urgency";

type Review = {
  id: string;
  rating: number;
  title: string;
  body: string;
  authorName: string;
  isVerifiedPurchase: boolean;
  helpfulCount: number;
  viewerFoundHelpful: boolean;
  createdAt: string;
};

export type ReviewsResponse = {
  reviews: Review[];
  summary: { total: number; average: number; distribution: Record<number, number> };
  pagination: { page: number; pageCount: number };
};

function Stars({ rating, interactive, onChange }: { rating: number; interactive?: boolean; onChange?: (rating: number) => void }) {
  const t = useTranslations("Reviews");
  return (
    <div className="flex shrink-0 gap-0.5" role={interactive ? "group" : "img"} aria-label={t("starRating", { rating })}>
      {[1, 2, 3, 4, 5].map((star) => {
        const color = star <= rating ? "fill-current text-[var(--pdp-rating)]" : "fill-transparent text-border";

        return interactive ? (
          <button key={star} type="button" onClick={() => onChange?.(star)} aria-label={t("starRating", { rating: star })}
            className="cursor-pointer">
            <Star aria-hidden="true" className={`size-4 ${color}`} />
          </button>
        ) : (
          <Star key={star} aria-hidden="true" className={`size-3 ${color}`} />
        );
      })}
    </div>
  );
}

export function ProductReviews({ productId, productName, preview }: {
  productId: string;
  productName: string;
  preview?: ReviewsResponse;
}) {
  const t = useTranslations("Reviews");
  const locale = useLocale();
  const hydrated = useStorefrontHydration();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<"helpful" | "recent">("helpful");
  const [showForm, setShowForm] = useState(false);
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [formError, setFormError] = useState("");

  const query = useQuery<ReviewsResponse>({
    queryKey: ["product-reviews", productId, page, sort],
    queryFn: async () => {
      const response = await fetch(`/api/products/${productId}/reviews?page=${page}&sort=${sort}`);
      if (!response.ok) throw new Error(t("loadError"));
      return response.json();
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch(`/api/products/${productId}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, title, body }),
      });
      const data = await response.json();
      if (!response.ok) throw Object.assign(new Error(data.error || t("submitError")), { status: response.status });
      return data;
    },
    onSuccess: () => {
      setShowForm(false);
      setTitle("");
      setBody("");
      setFormError("");
      queryClient.invalidateQueries({ queryKey: ["product-reviews", productId] });
    },
    onError: (error: Error & { status?: number }) => setFormError(error.message),
  });

  const helpfulMutation = useMutation({
    mutationFn: async (reviewId: string) => {
      const response = await fetch(`/api/reviews/${reviewId}/helpful`, { method: "POST" });
      if (!response.ok) throw new Error(t("signInToVote"));
      return response.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["product-reviews", productId] }),
  });

  const liveData = hydrated ? query.data : undefined;
  const sampleData = query.isSuccess && liveData?.summary.total === 0 ? preview : undefined;
  const data = sampleData ?? liveData;
  const reviewDate = new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: sampleData ? "Asia/Ho_Chi_Minh" : undefined,
  });

  return (
    <section id="reviews" tabIndex={-1} className="storefront-content scroll-mt-32 border-t border-border/70 py-6 focus:outline-none sm:py-8" aria-labelledby="reviews-heading">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h2 id="reviews-heading" className="m-0 font-heading text-xl font-medium leading-tight text-foreground sm:text-2xl">{t("title")}</h2>
          {sampleData && <span className="text-xs text-muted-foreground">{t("previewLabel")}</span>}
        </div>
        {!sampleData && (
          <Button type="button" onClick={() => setShowForm((value) => !value)} aria-expanded={showForm} variant={showForm ? "ghost" : "default"} size="xs" className="gap-1.5 rounded-lg px-3 tracking-normal">
            {!showForm && <Pencil className="size-3.5" aria-hidden="true" />}
            {showForm ? t("cancel") : t("writeReview")}
          </Button>
        )}
      </div>

      {!sampleData && showForm && (
        <form className="mb-4 max-w-2xl space-y-3 rounded-xl border border-border/75 bg-card p-4 shadow-xs" onSubmit={(event) => { event.preventDefault(); setFormError(""); submitMutation.mutate(); }}>
          <div><p className="mb-2 text-sm font-semibold">{t("rate", { productName })}</p><Stars rating={rating} interactive onChange={setRating} /></div>
          <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t("headlinePlaceholder")} minLength={3} maxLength={100} required className="rounded-lg" />
          <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder={t("bodyPlaceholder")} minLength={20} maxLength={3000} required rows={3} className="w-full resize-y rounded-lg border border-input bg-white px-3.5 py-2.5 text-sm outline-none transition-[border-color,box-shadow] focus:border-primary/50 focus:ring-3 focus:ring-primary/15" />
          {formError && <p className="text-sm text-destructive">{formError} {formError.toLowerCase().includes("sign in") && <Link href={`/${locale}/login`} className="font-semibold underline">{t("signIn")}</Link>}</p>}
          <Button type="submit" size="sm" disabled={submitMutation.isPending} className="rounded-lg">{submitMutation.isPending ? t("submitting") : t("submit")}</Button>
          <p className="text-xs text-muted-foreground">{t("moderationNote")}</p>
        </form>
      )}

      {!sampleData && (!hydrated || query.isLoading) && (
        <div role="status">
          <span className="sr-only">{t("loading")}</span>
          <div aria-hidden="true" className="grid gap-3 motion-safe:animate-pulse">
            <Skeleton className="h-5 w-52 max-w-full animate-none bg-primary/10" />
            <div className="grid gap-1.5 border-t border-border/70 pt-3">
              <Skeleton className="h-3 w-1/3 animate-none bg-primary/10" />
              <Skeleton className="h-4 w-1/2 animate-none bg-primary/10" />
              <Skeleton className="h-3.5 w-5/6 animate-none bg-primary/10" />
            </div>
          </div>
        </div>
      )}
      {!sampleData && hydrated && query.isError && <p role="status" className="py-3 text-sm text-destructive">{t("loadError")}</p>}

      {data && (
        <>
          {data.summary.total > 0 && (
            <div className="flex items-center justify-between gap-x-2">
              <details className="group peer min-w-0 flex-1">
                <summary className="flex min-h-8 w-fit cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 rounded-sm py-1 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className="font-semibold tabular-nums text-foreground">{data.summary.average.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} / 5</span>
                    <RatingStars tenths={Math.round(data.summary.average * 10)} />
                  </span>
                  <span className="whitespace-nowrap text-muted-foreground">{t("reviewCount", { count: data.summary.total })}</span>
                  <span className="whitespace-nowrap text-foreground/75 underline decoration-foreground/35 underline-offset-2 group-hover:decoration-current">{t("ratingDetails")}</span>
                </summary>
                <div className="grid max-w-sm gap-1.5 pt-1.5 pb-2.5">
                  {[5, 4, 3, 2, 1].map((star) => {
                    const count = data.summary.distribution[star] ?? 0;
                    const percentage = Math.round((count / data.summary.total) * 100);
                    return (
                      <div key={star} className="grid grid-cols-[2rem_1fr_2.25rem] items-center gap-2 text-xs tabular-nums">
                        <span>{star} ★</span>
                        <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full bg-primary/70" style={{ width: `${percentage}%` }} />
                        </div>
                        <span className="text-right text-muted-foreground">{percentage}%</span>
                      </div>
                    );
                  })}
                </div>
              </details>
              {!sampleData && (
                <div className="relative shrink-0 peer-open:self-start">
                  <select
                    value={sort}
                    onChange={(event) => { setSort(event.target.value as "helpful" | "recent"); setPage(1); }}
                    aria-label={t("sortReviews")}
                    className="h-8 cursor-pointer appearance-none rounded-md bg-transparent pr-5 pl-2 text-xs font-medium leading-4 text-foreground hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <option value="helpful">{t("mostHelpful")}</option>
                    <option value="recent">{t("mostRecent")}</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-1 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                </div>
              )}
            </div>
          )}
          {data.reviews.length === 0 ? (
            <div className="mt-2 rounded-lg bg-muted px-4 py-4 text-center">
              <p className="text-sm font-medium text-foreground">
                {locale === "vi" ? "Chưa có đánh giá đã xác minh" : t("empty")}
              </p>
              {locale === "vi" && <p className="mt-1 text-xs text-muted-foreground">Chia sẻ trải nghiệm nếu bạn đã sử dụng sản phẩm.</p>}
            </div>
          ) : (
            <div className="mt-4 divide-y divide-border/70 border-t border-border/70">
              {data.reviews.map((review) => (
                <article key={review.id} className="grid gap-1 pt-3.5 pb-2.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-4 text-muted-foreground">
                    <Stars rating={review.rating} />
                    <p className="min-w-0 wrap-anywhere">
                      <span className="font-medium">{review.authorName}</span> · <time className="whitespace-nowrap tabular-nums" dateTime={review.createdAt}>{reviewDate.format(new Date(review.createdAt))}</time>
                    </p>
                    {review.isVerifiedPurchase && (
                      <span className="inline-flex min-h-4 shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-1.5 font-medium text-emerald-800">
                        <CheckCircle2 className="size-3 shrink-0" aria-hidden="true" />{t("verifiedPurchase")}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1 mb-0 wrap-anywhere font-[family-name:inherit] text-sm font-semibold leading-5 tracking-normal text-foreground sm:text-base">{review.title}</h3>
                  <p className="max-w-[85ch] wrap-anywhere whitespace-pre-wrap text-sm leading-5 text-foreground/80">{review.body}</p>
                  {!sampleData && (
                    <button type="button" onClick={() => helpfulMutation.mutate(review.id)} aria-pressed={review.viewerFoundHelpful}
                      className={`mt-0.5 inline-flex min-h-7 w-fit items-center gap-1.5 rounded-full border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${review.viewerFoundHelpful ? "border-primary/20 bg-primary/5 text-primary" : "border-border/35 text-foreground/75 hover:border-primary/25 hover:text-primary"}`}>
                      <ThumbsUp className="size-3.5" aria-hidden="true" />
                      {t("helpful")} {review.helpfulCount > 0 && <span className="tabular-nums">({review.helpfulCount})</span>}
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
          {data.pagination.pageCount > 1 && (
            <div className="mt-2 flex items-center justify-end gap-2">
              <Button variant="outline" size="xs" disabled={page === 1} onClick={() => setPage((value) => value - 1)} className="rounded-lg">{t("previous")}</Button>
              <span className="text-xs tabular-nums text-muted-foreground">{page} / {data.pagination.pageCount}</span>
              <Button variant="outline" size="xs" disabled={page === data.pagination.pageCount} onClick={() => setPage((value) => value + 1)} className="rounded-lg">{t("next")}</Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function RatingStars({ tenths }: { tenths: number }) {
  return (
    <span className="inline-flex shrink-0 gap-0.5 text-[var(--pdp-rating)]" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((star) => {
        const fill = Math.min(100, Math.max(0, (tenths - star * 10) * 10));

        return (
          <span key={star} className="relative">
            <Star className="size-[0.9375rem]" strokeWidth={1.5} fill={fill === 100 ? "currentColor" : "none"} />
            {fill > 0 && fill < 100 && (
              <Star
                className="absolute inset-0 size-[0.9375rem] fill-current"
                strokeWidth={1.5}
                style={{ clipPath: `inset(0 ${100 - fill}% 0 0)` }}
              />
            )}
          </span>
        );
      })}
    </span>
  );
}

function jumpToReviews(event: MouseEvent<HTMLAnchorElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const reviews = document.getElementById("reviews");
  if (!reviews) return;

  event.preventDefault();
  if (window.location.hash !== "#reviews") window.history.pushState(null, "", "#reviews");
  reviews.focus({ preventScroll: true });
  reviews.scrollIntoView({ behavior: "smooth" });
}

export function ProductRatingInline({ productId, sold, initialSummary, preview, previewSold }: {
  productId: string;
  sold?: number;
  initialSummary: { total: number; average: number };
  preview?: ReviewsResponse["summary"];
  previewSold?: number;
}) {
  const t = useTranslations("Reviews");
  const tOffer = useTranslations("ProductOffer");
  const locale = useLocale();
  const hydrated = useStorefrontHydration();
  const query = useQuery<ReviewsResponse>({
    queryKey: ["product-reviews", productId, 1, "helpful"],
    queryFn: async () => {
      const response = await fetch(`/api/products/${productId}/reviews?page=1&sort=helpful`);
      if (!response.ok) throw new Error(t("loadError"));
      return response.json();
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const liveSummary = (hydrated ? query.data?.summary : undefined) ?? initialSummary;
  const sampleSummary = hydrated && query.isSuccess && query.data.summary.total === 0 ? preview : undefined;
  const summary = sampleSummary ?? liveSummary;
  const sampleSales = sold === 0 ? previewSold : undefined;
  const displayedSales = sampleSales ?? sold ?? 0;
  const hasReviews = summary.total > 0;
  const loading = !hasReviews && (!hydrated || query.isPending);
  const failed = !hasReviews && hydrated && query.isError;
  const hasLeadingMeta = hasReviews || loading || failed || displayedSales > 0;

  const ratingTenths = Math.round(summary.average * 10);
  const formattedRating = (ratingTenths / 10).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const reviewCount = t("reviewCount", { count: summary.total });
  const linkClassName = "group inline-flex min-h-6 items-center gap-2 rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
  const countClassName = "underline-offset-2   group-focus-visible:underline";
  return (
    <div className="flex flex-col gap-1.5 text-[0.8125rem] leading-5 text-muted-foreground">
      {hasLeadingMeta && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          {loading && <span role="status" className="my-1 h-4 w-40 rounded-sm bg-primary/10 motion-safe:animate-pulse"><span className="sr-only">{t("loading")}</span></span>}
          {hasReviews && (
            <a href="#reviews" onClick={jumpToReviews} className={linkClassName} aria-label={`${t("starRating", { rating: ratingTenths / 10 })}, ${reviewCount}`}>
              <span className="font-medium tabular-nums text-foreground">{formattedRating}</span>
              <RatingStars tenths={ratingTenths} />
              <span className={countClassName}>{reviewCount}</span>
            </a>
          )}
          {failed && (
            <a href="#reviews" onClick={jumpToReviews} className={linkClassName}>
              <span className={countClassName}>{t("viewReviews")}</span>
            </a>
          )}
          {displayedSales > 0 && (
            <span className={(hasReviews || loading || failed) ? "border-s border-border ps-2.5" : undefined}>
              {tOffer("soldCount", { count: formatSalesCount(displayedSales, locale) })}
            </span>
          )}
        </div>
      )}
      <div className="group inline-flex min-h-7 items-center gap-2 rounded-sm text-[0.8125rem] font-medium text-foreground/90 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >

        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" className="size-6 shrink-0">
          <path
            fill="#009FA0"
            d="M10.4 2.5H23.5v8.8c0 3.75-2.3 6.75-5.75 7.35H.5V12.4C.5 6.95 4.95 2.5 10.4 2.5Z"
          />
          <path
            fill="#FFFFFF"
            d="M6.2 7.9a1.1 1.1 0 0 0-1.06 1.39l1.92 6.42a1.15 1.15 0 0 0 2.18.04L12 10.65l2.76 5.1a1.15 1.15 0 0 0 2.18-.04l1.92-6.42a1.1 1.1 0 1 0-2.1-.63l-1.14 4.02-2.61-4.88a1.15 1.15 0 0 0-2.02 0l-2.61 4.88-1.14-4.02A1.1 1.1 0 0 0 6.2 7.9Z"
          />
          <path fill="#E90D0B" d="M.5 19.85h16.95c-1.05.98-2.45 1.65-4.15 1.65H.5v-1.65Z" />
        </svg>
        <span className={countClassName}>{tOffer("availableAtWatsons")}</span>
        <a
          href="https://www.watsons.vn/vi/all-brands/list/21178/auria"
          target="_blank"
          rel="noopener noreferrer"
        > <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}
