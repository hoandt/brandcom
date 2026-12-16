"use client";

import { useState, type MouseEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, CheckCircle2, Star, ThumbsUp } from "lucide-react";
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
    <div className="flex gap-0.5" role={interactive ? "group" : "img"} aria-label={t("starRating", { rating })}>
      {[1, 2, 3, 4, 5].map((star) => (
        interactive ? (
          <button key={star} type="button" onClick={() => onChange?.(star)} aria-label={t("starRating", { rating: star })}
            className="cursor-pointer">
            <Star aria-hidden="true" className={`h-4 w-4 ${star <= rating ? "fill-foreground text-foreground" : "fill-transparent text-border"}`} />
          </button>
        ) : (
          <Star key={star} aria-hidden="true" className={`size-3.5 ${star <= rating ? "fill-current text-primary/80" : "fill-transparent text-border"}`} />
        )
      ))}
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
  const summary = data?.summary;
  const reviewDate = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: sampleData ? "Asia/Ho_Chi_Minh" : undefined,
  });

  return (
    <section id="reviews" tabIndex={-1} className="w-full scroll-mt-32 border-t border-border/70 px-4 py-12 focus:outline-none sm:px-6 lg:px-0 lg:py-7" aria-labelledby="reviews-heading">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex flex-col justify-between gap-5 border-b border-border/70 pb-7 sm:flex-row sm:items-end lg:mb-5 lg:gap-3 lg:pb-5">
          <div>
            <h2 id="reviews-heading" className="font-heading text-3xl font-medium text-foreground/85 sm:text-4xl lg:text-3xl">{t("title")}</h2>
            {sampleData && <p className="mt-2 text-sm text-muted-foreground">{t("previewLabel")}</p>}
          </div>
          {!sampleData && (
            <Button onClick={() => setShowForm((value) => !value)} variant="outline" className="rounded-[12px] border-border text-foreground hover:bg-muted hover:text-foreground">
              {showForm ? t("cancel") : t("writeReview")}
            </Button>
          )}
        </div>

        {!sampleData && showForm && (
          <form className="mb-10 max-w-2xl space-y-4 rounded-xl border border-border/75 bg-card p-5 shadow-xs" onSubmit={(event) => { event.preventDefault(); setFormError(""); submitMutation.mutate(); }}>
            <div><p className="mb-2 text-sm font-semibold">{t("rate", { productName })}</p><Stars rating={rating} interactive onChange={setRating} /></div>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t("headlinePlaceholder")} minLength={3} maxLength={100} required className="rounded-lg" />
            <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder={t("bodyPlaceholder")} minLength={20} maxLength={3000} required rows={5} className="w-full resize-y rounded-lg border border-input bg-white px-3.5 py-2.5 text-sm outline-none transition-[border-color,box-shadow] focus:border-primary/50 focus:ring-3 focus:ring-primary/15" />
            {formError && <p className="text-sm text-destructive">{formError} {formError.toLowerCase().includes("sign in") && <Link href={`/${locale}/login`} className="font-semibold underline">{t("signIn")}</Link>}</p>}
            <Button type="submit" disabled={submitMutation.isPending} className="rounded-lg">{submitMutation.isPending ? t("submitting") : t("submit")}</Button>
            <p className="text-xs text-muted-foreground">{t("moderationNote")}</p>
          </form>
        )}

        {!sampleData && (!hydrated || query.isLoading) && (
          <div role="status">
            <span className="sr-only">{t("loading")}</span>
            <div aria-hidden="true" className="grid gap-6 motion-safe:animate-pulse">
              <div className="grid gap-2.5">
                <Skeleton className="h-10 w-16 animate-none bg-primary/10" />
                <Skeleton className="h-4 w-44 max-w-full animate-none bg-primary/10" />
                <div className="grid gap-2 pt-2">
                  {Array.from({ length: 5 }, (_, index) => (
                    <Skeleton key={index} className="h-2 w-full animate-none rounded-full bg-primary/10" />
                  ))}
                </div>
              </div>
              <div className="grid gap-2 border-t border-border/70 pt-5">
                <Skeleton className="h-4 w-1/2 animate-none bg-primary/10" />
                <Skeleton className="h-3 w-1/3 animate-none bg-primary/10" />
                <Skeleton className="mt-2 h-3.5 w-5/6 animate-none bg-primary/10" />
              </div>
            </div>
          </div>
        )}
        {!sampleData && hydrated && query.isError && <p className="py-8 text-sm text-destructive">{t("loadError")}</p>}

        {data && (
          <div className="grid gap-10 lg:gap-6">
            <aside>
              <div className="flex items-end gap-2"><span className="text-5xl font-semibold text-foreground">{summary?.average.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span><span className="pb-1 text-sm text-muted-foreground">/ 5</span></div>
              <div className="my-3 flex items-center gap-2"><Stars rating={Math.round(summary?.average || 0)} /><span className="text-sm text-muted-foreground">{t("globalRatings", { count: summary?.total || 0 })}</span></div>
              <div className="mt-5 space-y-2">
                {[5, 4, 3, 2, 1].map((star) => {
                  const count = summary?.distribution[star] || 0;
                  const percentage = summary?.total ? Math.round((count / summary.total) * 100) : 0;
                  return (
                    <div key={star} className="grid grid-cols-[34px_1fr_36px] items-center gap-2 text-xs">
                      <span>{star} ★</span>
                      <div className="h-2 overflow-hidden bg-muted">
                        <div className="h-full bg-primary/70" style={{ width: `${percentage}%` }} />
                      </div>
                      <span className="text-right text-muted-foreground">{percentage}%</span>
                    </div>
                  );
                })}
              </div>
            </aside>

            <div>
              {!sampleData && (
                <div className="mb-2 flex justify-end">
                  <select value={sort} onChange={(event) => { setSort(event.target.value as "helpful" | "recent"); setPage(1); }} className="border bg-background px-3 py-2 text-xs font-medium outline-none">
                    <option value="helpful">{t("mostHelpful")}</option><option value="recent">{t("mostRecent")}</option>
                  </select>
                </div>
              )}
              {data.reviews.length === 0 ? (
                <div className="rounded-[12px] bg-muted px-5 py-12 text-center">
                  <p className="mt-3 text-sm font-semibold text-foreground">
                    {locale === "vi" ? "Chưa có đánh giá đã xác minh" : t("empty")}
                  </p>
                  <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-muted-foreground">
                    {locale === "vi" && "Chia sẻ trải nghiệm nếu bạn đã sử dụng sản phẩm."}
                  </p>
                </div>
              ) : data.reviews.map((review) => (
                <article key={review.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2.5 border-t border-border/70 py-6 first:border-t-0">
                  <div className="pt-[5px]">
                    <Stars rating={review.rating} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="m-0 break-words font-[family-name:inherit] text-base font-semibold leading-6 tracking-normal text-foreground">{review.title}</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">{review.authorName} · {reviewDate.format(new Date(review.createdAt))}</p>
                    {review.isVerifiedPurchase && <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-muted-foreground"><CheckCircle2 className="size-3.5" />{t("verifiedPurchase")}</p>}
                    <p className="mt-3 break-words whitespace-pre-wrap text-sm leading-6 text-foreground/80">{review.body}</p>
                    {!sampleData && (
                      <button onClick={() => helpfulMutation.mutate(review.id)} className={`mt-4 flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${review.viewerFoundHelpful ? "border-primary/30 bg-primary/5 text-primary" : "border-border/75 hover:border-primary/30 hover:text-primary"}`}><ThumbsUp className="h-3.5 w-3.5" />{t("helpful")} {review.helpfulCount > 0 && `(${review.helpfulCount})`}</button>
                    )}
                  </div>
                </article>
              ))}
              {data.pagination.pageCount > 1 && <div className="mt-5 flex items-center justify-end gap-3"><Button variant="outline" disabled={page === 1} onClick={() => setPage((value) => value - 1)} className="rounded-lg">{t("previous")}</Button><span className="text-xs text-muted-foreground">{page} / {data.pagination.pageCount}</span><Button variant="outline" disabled={page === data.pagination.pageCount} onClick={() => setPage((value) => value + 1)} className="rounded-lg">{t("next")}</Button></div>}
            </div>
          </div>
        )}
      </div>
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
  const countClassName = "underline-offset-2 group-hover:underline group-focus-visible:underline";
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
      <div>
        <a
          href="https://www.watsons.vn/vi/all-brands/list/21178/auria"
          target="_blank"
          rel="noopener noreferrer"
          className="group inline-flex min-h-7 items-center gap-2 rounded-sm text-[0.8125rem] font-medium text-foreground/90 transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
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
          <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}
