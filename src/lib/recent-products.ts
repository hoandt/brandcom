export const RECENT_PRODUCTS_COOKIE = "auria-recent-products";
const recentProductsLimit = 6;
const recentProductsSeconds = 30 * 24 * 60 * 60;
const changeEvent = "auria-recent-products-change";

export function parseRecentProducts(value: string) {
  return [...new Set(value.split(".").filter(id => /^[a-zA-Z0-9_-]{1,100}$/.test(id)))].slice(0, recentProductsLimit);
}

export function readRecentProductsCookie() {
  const prefix = `${RECENT_PRODUCTS_COOKIE}=`;
  return document.cookie.split("; ").find(cookie => cookie.startsWith(prefix))?.slice(prefix.length) ?? "";
}

export function recordProductView(productId: string) {
  const ids = parseRecentProducts(`${productId}.${readRecentProductsCookie()}`);
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${RECENT_PRODUCTS_COOKIE}=${ids.join(".")}; Max-Age=${recentProductsSeconds}; Path=/; SameSite=Lax${secure}`;
  window.dispatchEvent(new Event(changeEvent));
}

export function subscribeToRecentProducts(update: () => void) {
  window.addEventListener(changeEvent, update);
  window.addEventListener("focus", update);
  return () => {
    window.removeEventListener(changeEvent, update);
    window.removeEventListener("focus", update);
  };
}
