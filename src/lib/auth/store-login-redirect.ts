const storeOrigin = "https://store.invalid"

export function safeStoreLoginRedirect(value: unknown, locale: string) {
  const fallback = `/${locale}/account`
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return fallback
  }

  if (!URL.canParse(value, storeOrigin)) {
    return fallback
  }

  const url = new URL(value, storeOrigin)
  return url.origin === storeOrigin && !url.pathname.startsWith("//")
    ? `${url.pathname}${url.search}${url.hash}`
    : fallback
}
