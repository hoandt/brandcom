"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Search } from "lucide-react";
import { storefrontSearchMaxLength, storefrontSearchMinLength, type StorefrontSearchResult } from "@/lib/storefront-search";
import { cn, formatStorefrontProductName } from "@/lib/utils";

export function StorefrontSearch({ locale, focusOnMount, onNavigate }: {
  locale: string;
  focusOnMount?: "keyboard" | "pointer";
  onNavigate?: () => void;
}) {
  const t = useTranslations("Navbar");
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [value, setValue] = useState("");
  const [debouncedTerm, setDebouncedTerm] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [pointerFocus, setPointerFocus] = useState(focusOnMount === "pointer");
  const term = value.trim().toLowerCase();
  const canSearch = term.length >= storefrontSearchMinLength && term.length <= storefrontSearchMaxLength;
  const queryReady = canSearch && term === debouncedTerm;

  useLayoutEffect(() => {
    if (focusOnMount) input.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedTerm(term), 200);
    return () => window.clearTimeout(timer);
  }, [term]);

  const query = useQuery({
    queryKey: ["storefront", "live-search", debouncedTerm],
    enabled: queryReady,
    staleTime: 45_000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async ({ signal }): Promise<StorefrontSearchResult[]> => {
      const response = await fetch(`/api/storefront/search?${new URLSearchParams({ q: debouncedTerm })}`, { signal });
      if (!response.ok) throw new Error("Unable to search products");
      const data: { results: StorefrontSearchResult[] } = await response.json();
      return data.results;
    },
  });
  const results = queryReady ? query.data ?? [] : [];
  const popupOpen = canSearch && showSuggestions;
  const activeResult = popupOpen ? results[activeIndex] : undefined;
  const showError = queryReady && query.isError && !results.length;
  const showLoading = canSearch && (!queryReady || query.isPending);

  function productHref({ slug, variant }: StorefrontSearchResult) {
    const href = `/${locale}/products/${encodeURIComponent(slug)}`;
    return variant?.inStock ? `${href}?${new URLSearchParams({ variant: variant.id })}` : href;
  }

  function hideSuggestions() {
    setShowSuggestions(false);
    setActiveIndex(-1);
  }

  function finishSearch() {
    setValue("");
    hideSuggestions();
    onNavigate?.();
  }

  function moveSelection(event: KeyboardEvent<HTMLInputElement>) {
    if (!results.length || event.nativeEvent.isComposing) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;

    event.preventDefault();
    setShowSuggestions(true);
    const next = event.key === "ArrowDown"
      ? Math.min(activeIndex + 1, results.length - 1)
      : activeIndex < 0 ? results.length - 1 : Math.max(activeIndex - 1, 0);
    setActiveIndex(next);
    requestAnimationFrame(() => document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" }));
  }

  return (
    <form
      role="search"
      className="relative min-w-0 flex-1 font-sans"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) hideSuggestions();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const result = activeResult ?? results[0];
        if (popupOpen && result) {
          router.push(productHref(result));
          finishSearch();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          hideSuggestions();
        }
      }}
    >
      <div className={cn(
        "flex h-10 items-center gap-2 rounded-lg border border-border/75 bg-stone-50 px-3 text-foreground",
        !pointerFocus && "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-1 has-[input:focus-visible]:outline-primary",
      )}>
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={input}
          type="search"
          role="combobox"
          autoComplete="off"
          maxLength={storefrontSearchMaxLength}
          aria-label={t("searchPlaceholder")}
          aria-autocomplete="list"
          aria-expanded={popupOpen && results.length > 0}
          aria-controls={popupOpen && results.length ? listId : undefined}
          aria-activedescendant={activeResult ? `${listId}-${activeIndex}` : undefined}
          placeholder={t("searchPlaceholder")}
          className={cn("h-full min-w-0 flex-1 bg-transparent outline-none", focusOnMount ? "text-base" : "text-sm")}
          value={value}
          onFocus={() => setShowSuggestions(true)}
          onBlur={() => setPointerFocus(false)}
          onPointerDown={() => setPointerFocus(true)}
          onChange={(event) => {
            setValue(event.target.value);
            setActiveIndex(-1);
            setShowSuggestions(true);
          }}
          onKeyDown={moveSelection}
        />
      </div>

      {popupOpen && (
        <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-md border border-border bg-background text-sm text-foreground shadow-lg">
          {showLoading && <p role="status" className="px-3 py-3 text-muted-foreground">{t("searchLoading")}</p>}
          {showError && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3">
              <span role="status" className="text-muted-foreground">{t("searchError")}</span>
              <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => void query.refetch()}>
                {t("searchRetry")}
              </button>
            </div>
          )}
          {!showLoading && !showError && !results.length && (
            <p role="status" className="px-3 py-3 text-muted-foreground">{t("searchEmpty")}</p>
          )}
          {results.length > 0 && (
            <ul id={listId} role="listbox" aria-label={t("searchResults")} className="max-h-[min(24rem,50dvh)] overflow-y-auto overscroll-contain p-1">
              {results.map((result, index) => (
                <li key={result.variant?.id ?? result.id} role="presentation">
                  <Link
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    href={productHref(result)}
                    prefetch={false}
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onNavigate={finishSearch}
                    className={cn("flex items-center justify-between gap-3 rounded-sm px-2.5 py-2.5 hover:bg-accent", index === activeIndex && "bg-accent")}
                  >
                    <div className="min-w-0">
                      <div className="font-medium">{formatStorefrontProductName(result.name, locale)}</div>
                      {result.variant && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                          <span className="break-all font-medium text-primary">SKU {result.variant.sku}</span>
                          <span>{result.variant.name}</span>
                          {!result.variant.inStock && <span>{t("searchSoldOut")}</span>}
                        </div>
                      )}
                    </div>
                    <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}
