import { importPKCS8, SignJWT } from "jose";
import { z } from "zod";

const appleMapsOrigin = "https://maps-api.apple.com";
const hoChiMinhSearchHint = "10.7769,106.7009";
const coordinatesSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
const appleCoordinatesSchema = z.union([
  coordinatesSchema,
  z.object({ latitude: coordinatesSchema.shape.lat, longitude: coordinatesSchema.shape.lng })
    .transform(({ latitude, longitude }) => ({ lat: latitude, lng: longitude })),
]);
const appleResultSchema = z.object({
  displayLines: z.array(z.string()).optional(),
  formattedAddressLines: z.array(z.string()).optional(),
  name: z.string().optional(),
  structuredAddress: z.object({ fullThoroughfare: z.string().optional() }).optional(),
  location: z.unknown().optional(),
  coordinate: z.unknown().optional(),
  completionUrl: z.string().optional(),
});

export type AddressSuggestion = {
  street: string;
  area: string;
  coordinates?: z.infer<typeof coordinatesSchema>;
  completionUrl?: string;
};

type AccessToken = { value: string; expiresAt: number };
type SearchCacheEntry<T> = { value: T; expiresAt: number };

const globalForAppleMaps = globalThis as unknown as {
  __appleMapsAccessToken?: AccessToken;
  __appleMapsPendingToken?: Promise<AccessToken>;
  __appleMapsSearchCache?: Map<string, SearchCacheEntry<AddressSuggestion[]>>;
  __appleMapsResolveCache?: Map<string, SearchCacheEntry<z.infer<typeof coordinatesSchema> | null>>;
};

const SEARCH_CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 250;

function getSearchCache() {
  return (globalForAppleMaps.__appleMapsSearchCache ??= new Map());
}

function getResolveCache() {
  return (globalForAppleMaps.__appleMapsResolveCache ??= new Map());
}

function setBoundedCache<T>(cache: Map<string, SearchCacheEntry<T>>, key: string, value: T) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });
}

async function requestAccessToken(): Promise<AccessToken> {
  const teamId = process.env.MAPKIT_TEAM_ID?.trim();
  const keyId = process.env.MAPKIT_KEY_ID?.trim();
  const pem = process.env.MAPKIT_PRIVATE_KEY?.trim().replace(/\\n/g, "\n");
  if (!teamId || !keyId || !pem) throw new Error("Apple Maps is unavailable");

  const key = await importPKCS8(pem, "ES256");
  const jwt = await new SignJWT({ scope: "server_api" })
    .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: keyId })
    .setIssuer(teamId)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key);
  const response = await fetch(new URL("/v1/token", appleMapsOrigin), {
    headers: { Authorization: `Bearer ${jwt}` },
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error("Apple Maps authorization failed");

  const data = z.object({ accessToken: z.string().min(1), expiresInSeconds: z.number().positive() }).parse(await response.json());
  return { value: data.accessToken, expiresAt: Date.now() + data.expiresInSeconds * 1000 };
}

async function getAccessToken() {
  const existing = globalForAppleMaps.__appleMapsAccessToken;
  if (existing && existing.expiresAt > Date.now() + 30_000) return existing;
  globalForAppleMaps.__appleMapsPendingToken ??= requestAccessToken().then((token) => {
    globalForAppleMaps.__appleMapsAccessToken = token;
    return token;
  }).finally(() => { globalForAppleMaps.__appleMapsPendingToken = undefined; });
  return globalForAppleMaps.__appleMapsPendingToken;
}

function completionSearchUrl(value: string) {
  const relative = URL.canParse(value, appleMapsOrigin) && new URL(value, appleMapsOrigin);
  if (!relative || relative.origin !== appleMapsOrigin || relative.pathname !== "/v1/search") return null;
  const query = relative.searchParams.get("q");
  if (!query) return null;

  const url = new URL("/v1/search", appleMapsOrigin);
  url.searchParams.set("q", query);
  const metadata = relative.searchParams.get("metadata");
  if (metadata) url.searchParams.set("metadata", metadata);
  return url;
}

async function searchAppleMaps(url: URL, signal: AbortSignal) {
  signal.throwIfAborted();
  const token = await getAccessToken();
  url.searchParams.set("limitToCountries", "VN");
  url.searchParams.set("lang", "vi-VN");
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token.value}` },
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
    redirect: "error",
  });
  if (response.status === 401 && globalForAppleMaps.__appleMapsAccessToken === token) {
    globalForAppleMaps.__appleMapsAccessToken = undefined;
  }
  if (!response.ok) throw new Error("Apple Maps search failed");
  return z.object({ results: z.array(z.unknown()) }).parse(await response.json()).results;
}

export async function searchDeliveryAddresses(query: string, area: string, signal: AbortSignal): Promise<AddressSuggestion[]> {
  const cacheKey = `${query.toLowerCase()}::${area.toLowerCase()}`;
  const cache = getSearchCache();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const url = new URL("/v1/searchAutocomplete", appleMapsOrigin);
  url.searchParams.set("q", area ? `${query}, ${area}` : query);
  if (!area) url.searchParams.set("searchLocation", hoChiMinhSearchHint);
  url.searchParams.set("resultTypeFilter", "address");
  url.searchParams.set("excludeAddressCategories", "Country,AdministrativeArea,SubAdministrativeArea,Locality,SubLocality,PostalCode");
  const results = await searchAppleMaps(url, signal);

  const suggestions = results.flatMap((entry) => {
    const { data } = appleResultSchema.safeParse(entry);
    const street = data?.structuredAddress?.fullThoroughfare?.trim() || data?.displayLines?.[0]?.trim();
    if (!street) return [];
    const completionUrl = data?.completionUrl;
    const coordinates = appleCoordinatesSchema.safeParse(data?.location).data;
    if (!coordinates && (!completionUrl || !completionSearchUrl(completionUrl))) return [];
    return [{ street, area: data?.displayLines?.slice(1).join(", ") ?? "", coordinates, completionUrl }];
  }).slice(0, 6);

  setBoundedCache(cache, cacheKey, suggestions);
  return suggestions;
}

function normalizeStreet(street?: string) {
  return street?.normalize("NFD").toLowerCase().replace(/\p{Diacritic}/gu, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();
}

export async function resolveDeliveryAddress(completionUrl: string, street: string, signal: AbortSignal) {
  const cacheKey = `${completionUrl}::${street.toLowerCase()}`;
  const cache = getResolveCache();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const url = completionSearchUrl(completionUrl);
  if (!url) return null;
  const results = await searchAppleMaps(url, signal);
  const expected = normalizeStreet(street);
  for (const result of results) {
    const { data } = appleResultSchema.safeParse(result);
    if (!data) continue;
    const labels = [data.name, data.structuredAddress?.fullThoroughfare, data.formattedAddressLines?.[0]];
    if (!labels.some((label) => normalizeStreet(label) === expected || normalizeStreet(label?.split(",")[0]) === expected)) continue;
    const coordinates = appleCoordinatesSchema.safeParse(data.coordinate).data;
    if (coordinates) {
      setBoundedCache(cache, cacheKey, coordinates);
      return coordinates;
    }
  }
  return null;
}

export async function geocodeDeliveryAddress(
  query: string,
  signal?: AbortSignal,
): Promise<z.infer<typeof coordinatesSchema> | null> {
  const normalizedQuery = query.trim().replace(/\s+/g, " ");
  if (!normalizedQuery) return null;

  const cacheKey = `geocode::${normalizedQuery.toLowerCase()}`;
  const cache = getResolveCache();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const effectiveSignal = signal ?? AbortSignal.timeout(5000);
  const endpoints = [
    () => {
      const url = new URL("/v1/geocode", appleMapsOrigin);
      url.searchParams.set("q", normalizedQuery);
      return url;
    },
    () => {
      const url = new URL("/v1/search", appleMapsOrigin);
      url.searchParams.set("q", normalizedQuery);
      url.searchParams.set("searchLocation", hoChiMinhSearchHint);
      return url;
    },
  ];

  for (const buildUrl of endpoints) {
    try {
      const results = await searchAppleMaps(buildUrl(), effectiveSignal);
      for (const result of results) {
        const { data } = appleResultSchema.safeParse(result);
        if (!data) continue;
        const coordinates =
          appleCoordinatesSchema.safeParse(data.coordinate).data ??
          appleCoordinatesSchema.safeParse(data.location).data;
        if (coordinates) {
          setBoundedCache(cache, cacheKey, coordinates);
          return coordinates;
        }
      }
    } catch {
      // Try next Apple Maps lookup strategy.
    }
  }

  setBoundedCache(cache, cacheKey, null);
  return null;
}
