"use client";

import { useLocale, useTranslations } from "next-intl";
import { Checkout as en } from "../../../messages/en.json";
import { Checkout as th } from "../../../messages/th.json";
import { Checkout as vi } from "../../../messages/vi.json";

type AddressAutocompleteKey = Extract<keyof typeof vi, `addressAutocomplete${string}`>;

export function useAddressAutocompleteCopy() {
  const locale = useLocale();
  const t = useTranslations("Checkout");
  const fallback = locale === "en" ? en : locale === "th" ? th : vi;

  // An open checkout can still have the locale payload from before a refresh.
  return (key: AddressAutocompleteKey) => t.has(key) ? t(key) : fallback[key];
}
