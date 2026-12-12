"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2, MapPin, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState, type KeyboardEvent, type Ref } from "react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { AddressSuggestion } from "@/lib/apple-address-search";
import { cn } from "@/lib/utils";
import { useAddressAutocompleteCopy } from "./address-autocomplete-copy";

type Props = {
  id: string;
  name: string;
  value: string;
  area: string;
  error?: string;
  inputRef: Ref<HTMLInputElement>;
  onBlur: () => void;
  onChange: (value: string) => void;
  onSelect: (suggestion: AddressSuggestion) => void;
};

function stripDiacritics(input: string) {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

function HighlightedStreet({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim();
  if (!trimmed) return <>{text}</>;

  const normalizedQuery = stripDiacritics(trimmed);
  const chars = Array.from(text);
  const normalizedChars = chars.map((ch) => stripDiacritics(ch));
  const normalizedText = normalizedChars.join("");
  const matchIdx = normalizedText.indexOf(normalizedQuery);

  if (matchIdx < 0) return <>{text}</>;

  let charStart = 0;
  let normPos = 0;
  while (charStart < chars.length && normPos < matchIdx) {
    normPos += normalizedChars[charStart].length;
    charStart += 1;
  }

  let charEnd = charStart;
  while (charEnd < chars.length && normPos < matchIdx + normalizedQuery.length) {
    normPos += normalizedChars[charEnd].length;
    charEnd += 1;
  }

  return (
    <>
      {chars.slice(0, charStart).join("")}
      <strong className="font-semibold text-foreground">{chars.slice(charStart, charEnd).join("")}</strong>
      {chars.slice(charEnd).join("")}
    </>
  );
}

export function DeliveryAddressAutocomplete({ id, value, area, error, inputRef, onBlur, onChange, onSelect }: Props) {
  const t = useTranslations("Checkout");
  const addressCopy = useAddressAutocompleteCopy();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const query = value.trim().slice(0, 160);
  const showPanel = open && query.length >= 3;
  const isDebouncing = showPanel && query !== debouncedQuery;

  useEffect(() => {
    if (!showPanel) {
      setDebouncedQuery("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedQuery(query), 120);
    return () => window.clearTimeout(timer);
  }, [query, showPanel]);

  const activeQuery = debouncedQuery.length >= 3 ? debouncedQuery : "";

  const suggestions = useQuery<AddressSuggestion[]>({
    queryKey: ["delivery-address-suggestions", activeQuery, area],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ q: activeQuery, area });
      const response = await fetch(`/api/locations/autocomplete?${params}`, { signal });
      if (!response.ok) throw new Error("Address autocomplete is unavailable");
      return (await response.json()).data;
    },
    enabled: showPanel && activeQuery.length >= 3,
    placeholderData: (previousData) => (showPanel ? previousData : undefined),
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const results = showPanel ? suggestions.data ?? [] : [];
  const showResults = showPanel && results.length > 0;
  const isSearching = showPanel && (isDebouncing || suggestions.isFetching);
  const isInitialLoading = showPanel && results.length === 0 && (isDebouncing || suggestions.isPending || suggestions.isFetching);

  function close() {
    setOpen(false);
    setActiveIndex(-1);
  }

  function select(suggestion: AddressSuggestion) {
    close();
    onSelect(suggestion);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && showPanel) {
      event.stopPropagation();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (query.length < 3) return;
      event.preventDefault();
      setOpen(true);
      if (!showResults) return;
      const next = event.key === "ArrowDown"
        ? Math.min(activeIndex + 1, results.length - 1)
        : activeIndex < 0 ? results.length - 1 : Math.max(0, activeIndex - 1);
      setActiveIndex(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && showPanel) {
      event.preventDefault();
      const suggestion = results[Math.max(activeIndex, 0)];
      if (suggestion) select(suggestion);
    }
  }

  return (
    <div className="relative space-y-1.5">
      <div
        className={cn(
          "relative flex min-h-12 items-center gap-3 overflow-hidden rounded-[12px] border bg-white px-3.5 transition-colors",
          error
            ? "border-destructive focus-within:ring-2 focus-within:ring-destructive/20"
            : "border-border/90 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10"
        )}
      >
        {isSearching ? (
          <Loader2
            className="h-[18px] w-[18px] shrink-0 animate-spin text-primary"
            aria-hidden
          />
        ) : (
          <MapPin
            className={cn(
              "h-[18px] w-[18px] shrink-0 transition-colors",
              error ? "text-destructive" : "text-muted-foreground/70"
            )}
            aria-hidden
          />
        )}
        <div className="relative min-w-0 flex-1">
          <Input
            id={id}
            type="search"
            form="auria-place-search-detached"
            name={`place-query-${listId}`}
            ref={inputRef}
            role="combobox"
            aria-label={addressCopy("addressAutocompleteLabel")}
            aria-autocomplete="list"
            aria-expanded={showPanel}
            aria-busy={isSearching}
            aria-controls={showResults ? listId : undefined}
            aria-activedescendant={showResults && results[activeIndex] ? `${listId}-${activeIndex}` : undefined}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : undefined}
            autoComplete="chrome-off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            data-lpignore="true"
            data-1p-ignore="true"
            data-form-type="other"
            placeholder={t("streetAddress")}
            value={value}
            className="h-12 min-w-0 border-0 bg-transparent px-0 pr-8 text-[15px] shadow-none outline-none placeholder:text-muted-foreground/50 focus-visible:border-0 focus-visible:ring-0 aria-invalid:border-0 aria-invalid:ring-0 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
            onFocus={() => {
              if (query.length >= 3) setOpen(true);
            }}
            onBlur={() => { close(); onBlur(); }}
            onKeyDown={handleKeyDown}
            onChange={(event) => { onChange(event.target.value); setOpen(true); setActiveIndex(-1); }}
          />
          {value && (
            <button
              type="button"
              aria-label={addressCopy("addressAutocompleteClear")}
              className="absolute inset-y-0 right-0 grid w-8 place-items-center rounded-[8px] text-muted-foreground/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => { close(); onChange(""); document.getElementById(id)?.focus(); }}
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      </div>
      {error && <p id={`${id}-error`} className="px-1 text-xs font-medium text-destructive">{error}</p>}
      {showPanel && (
        <div className="mt-1.5 overflow-hidden rounded-[12px] border border-border/90 bg-white shadow-[0_10px_28px_rgba(0,0,0,0.12)] md:absolute md:inset-x-0 md:top-full md:z-40">
          {showResults ? (
            <ul
              id={listId}
              role="listbox"
              aria-label={addressCopy("addressAutocompleteSuggestions")}
              className={cn(
                "m-0 max-h-60 list-none divide-y divide-border/50 overflow-y-auto overscroll-contain p-1 transition-opacity duration-150",
                isSearching && "opacity-65"
              )}
            >
              {results.map((result, index) => (
                <li
                  key={`${result.street}-${result.area}-${index}`}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === activeIndex}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-[9px] px-2.5 py-2.5 transition-colors hover:bg-muted/70",
                    index === activeIndex && "bg-primary/[0.06]"
                  )}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => select(result)}
                >
                  <span
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-full bg-muted/80 text-muted-foreground",
                      index === activeIndex && "bg-primary/10 text-primary"
                    )}
                  >
                    <MapPin className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 text-sm leading-snug text-foreground/85">
                    <span className="block truncate">
                      <HighlightedStreet text={result.street} query={query} />
                    </span>
                    {result.area && (
                      <span className="block truncate text-xs font-normal text-muted-foreground">
                        {result.area}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : isInitialLoading ? (
            <div role="status" aria-label={addressCopy("addressAutocompleteLoading")} className="divide-y divide-border/40 p-1">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-3 px-2.5 py-2.5">
                  <Skeleton className="size-8 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className={cn("h-3.5 rounded-[4px]", row === 1 ? "w-3/5" : "w-2/3")} />
                    <Skeleton className={cn("h-3 rounded-[4px]", row === 2 ? "w-1/2" : "w-4/5")} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div role="status" className="flex items-center gap-3 px-3.5 py-3 text-xs text-muted-foreground">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted/70 text-muted-foreground/70">
                <Search className="size-4" aria-hidden />
              </span>
              <p className="m-0 leading-relaxed">
                {addressCopy(suggestions.isError ? "addressAutocompleteUnavailable" : "addressAutocompleteEmpty")}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
