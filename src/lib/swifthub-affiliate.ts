import { brandConfig } from "@/lib/brand-config";

export function isAuriaAffiliateHost(host: string | undefined) {
  return host === "auria.fit" || host === "www.auria.fit";
}

export const swiftHubEnabled = isAuriaAffiliateHost(new URL(brandConfig.siteUrl).hostname);
export const swiftHubStore = "sh-e250cd1d-810b-455e-a55e-0857a8ea3552";
export const swiftHubScript = `https://aff.swifthub.net/track.js?store=${swiftHubStore}`;

export function openStoreCheckout(locale: string, router: { push: (href: string) => void }) {
  const href = `/${locale}/checkout`;
  // A document visit lets the URL-based tracker see checkout even without SPA support.
  if (swiftHubEnabled) window.location.assign(href);
  else router.push(href);
}
