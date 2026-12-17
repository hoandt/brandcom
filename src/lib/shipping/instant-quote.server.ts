import { z } from "zod";
import { geocodeDeliveryAddress } from "@/lib/apple-address-search";
import { prisma } from "@/lib/prisma";

export const instantQuoteRequestSchema = z.object({
  street: z.string().trim().min(1, "Street is required").max(200),
  ward: z.string().trim().min(1, "Ward is required").max(120),
  province: z.string().trim().min(1, "Province is required").max(120),
  cod: z.coerce.number().finite().min(0).max(500_000_000).default(0),
  latitude: z.coerce.number().finite().min(-90).max(90).optional(),
  longitude: z.coerce.number().finite().min(-180).max(180).optional(),
});

export type InstantQuoteRequest = z.infer<typeof instantQuoteRequestSchema>;

export type InstantQuoteOption = {
  service: string;
  label: string;
  fee: number;
  distance?: number;
};

export type InstantQuoteResponse = {
  ok: true;
  currency: "VND";
  options: InstantQuoteOption[];
  cheapestFee: number | null;
};

export class InstantQuoteError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "InstantQuoteError";
  }
}

const DEFAULT_GRAB_QUOTE_URL = "https://app.swifthub.net/api/quote/grab";
const DEFAULT_TIMEOUT_MS = 8_000;
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 200;

const DEFAULT_ORIGIN = {
  address: "32 Phan Thuc Duyen, Phường Tân Sơn, Thành Phố Hồ Chí Minh",
  cityCode: "SGN",
  coordinates: {
    latitude: 10.805878139653768,
    longitude: 106.65629720244033,
  },
} as const;

type OriginConfig = {
  address: string;
  cityCode: string;
  coordinates: {
    latitude: number;
    longitude: number;
  };
};

const ORIGIN_CACHE_TTL_MS = 5 * 60_000;
let cachedOrigin: { expiresAt: number; value: OriginConfig } | null = null;

const DEFAULT_SMALL_PACKAGE = {
  name: "Gói hàng Nhỏ",
  description: "Gói hàng Nhỏ",
  quantity: 1,
  dimensions: {
    weight: 500,
    depth: 20,
    width: 15,
    height: 10,
  },
} as const;

type CacheEntry = {
  expiresAt: number;
  value: InstantQuoteResponse;
};

const quoteCache = new Map<string, CacheEntry>();

async function resolveOriginConfig(): Promise<OriginConfig> {
  const envLat = Number(process.env.GRAB_ORIGIN_LAT);
  const envLng = Number(process.env.GRAB_ORIGIN_LNG);
  const cityCode = process.env.GRAB_ORIGIN_CITY_CODE?.trim() || DEFAULT_ORIGIN.cityCode;
  if (Number.isFinite(envLat) && envLat !== 0 && Number.isFinite(envLng) && envLng !== 0) {
    return {
      address: process.env.GRAB_ORIGIN_ADDRESS?.trim() || DEFAULT_ORIGIN.address,
      cityCode,
      coordinates: { latitude: envLat, longitude: envLng },
    };
  }

  if (cachedOrigin && cachedOrigin.expiresAt > Date.now()) {
    return cachedOrigin.value;
  }

  try {
    const warehouse = await prisma.warehouse.findFirst({
      where: { isDefault: true, isActive: true, isPickup: true },
      select: {
        address: true,
        wardName: true,
        districtName: true,
        provinceName: true,
        latitude: true,
        longitude: true,
      },
    });
    if (
      warehouse &&
      typeof warehouse.latitude === "number" &&
      Number.isFinite(warehouse.latitude) &&
      typeof warehouse.longitude === "number" &&
      Number.isFinite(warehouse.longitude)
    ) {
      const address = [
        ...new Set([warehouse.address, warehouse.wardName, warehouse.districtName, warehouse.provinceName].filter(Boolean)),
      ].join(", ");
      const resolved: OriginConfig = {
        address: address || DEFAULT_ORIGIN.address,
        cityCode,
        coordinates: {
          latitude: warehouse.latitude,
          longitude: warehouse.longitude,
        },
      };
      cachedOrigin = { expiresAt: Date.now() + ORIGIN_CACHE_TTL_MS, value: resolved };
      return resolved;
    }
  } catch {
    // Fall back to default WE41 coordinates if database is unavailable.
  }

  return {
    address: process.env.GRAB_ORIGIN_ADDRESS?.trim() || DEFAULT_ORIGIN.address,
    cityCode,
    coordinates: { ...DEFAULT_ORIGIN.coordinates },
  };
}

function roundCoord(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function buildCacheKey(input: InstantQuoteRequest, origin: OriginConfig): string {
  const originKey = `${roundCoord(origin.coordinates.latitude)},${roundCoord(origin.coordinates.longitude)}`;
  if (input.latitude !== undefined && input.longitude !== undefined) {
    return `${originKey}|coords|${roundCoord(input.latitude)}|${roundCoord(input.longitude)}`;
  }
  return [
    originKey,
    "addr",
    input.province.trim().toLowerCase(),
    input.ward.trim().toLowerCase(),
    input.street.trim().toLowerCase(),
  ].join("|");
}

function getCachedQuote(key: string): InstantQuoteResponse | null {
  const entry = quoteCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    quoteCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedQuote(key: string, value: InstantQuoteResponse): void {
  if (quoteCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = quoteCache.keys().next().value;
    if (oldestKey) quoteCache.delete(oldestKey);
  }
  quoteCache.set(key, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    value,
  });
}

export function clearInstantQuoteCache(): void {
  quoteCache.clear();
  cachedOrigin = null;
}

export function normalizeInstantQuotePayload(raw: unknown): InstantQuoteResponse {
  if (!raw || typeof raw !== "object") {
    throw new InstantQuoteError("Instant shipping quote is currently unavailable", 502);
  }

  const record = raw as { quotes?: unknown; options?: unknown; ok?: unknown };
  const options: InstantQuoteOption[] = [];

  if (Array.isArray(record.quotes)) {
    for (const item of record.quotes) {
      if (!item || typeof item !== "object") continue;
      const candidate = item as {
        service?: { type?: unknown; name?: unknown };
        amount?: unknown;
        distance?: unknown;
        corrupted?: unknown;
      };
      if (candidate.corrupted === true) continue;
      const fee = typeof candidate.amount === "number" ? Math.round(candidate.amount) : Number(candidate.amount);
      if (!Number.isFinite(fee) || fee < 0) continue;
      const service = typeof candidate.service?.type === "string" && candidate.service.type.trim()
        ? candidate.service.type.trim()
        : "INSTANT";
      const label = typeof candidate.service?.name === "string" && candidate.service.name.trim()
        ? candidate.service.name.trim()
        : "GrabExpress";
      const distance = typeof candidate.distance === "number" && Number.isFinite(candidate.distance)
        ? Math.round(candidate.distance)
        : undefined;
      options.push({ service, label, fee, ...(distance !== undefined ? { distance } : {}) });
    }
  } else if (record.ok !== false && Array.isArray(record.options)) {
    for (const item of record.options) {
      if (!item || typeof item !== "object") continue;
      const candidate = item as { service?: unknown; label?: unknown; fee?: unknown };
      const service = typeof candidate.service === "string" ? candidate.service.trim() : "";
      const label = typeof candidate.label === "string" ? candidate.label.trim() : "";
      const fee = typeof candidate.fee === "number" ? Math.round(candidate.fee) : Number(candidate.fee);
      if (!service || !label || !Number.isFinite(fee) || fee < 0) continue;
      options.push({ service, label, fee });
    }
  } else {
    throw new InstantQuoteError("Instant shipping is unavailable for this address", 422);
  }

  if (options.length === 0) {
    throw new InstantQuoteError("Instant shipping is unavailable for this address", 422);
  }

  const cheapestFee = Math.min(...options.map((o) => o.fee));

  return {
    ok: true,
    currency: "VND",
    options,
    cheapestFee,
  };
}

export async function fetchInstantShippingQuote(
  input: InstantQuoteRequest,
  deps?: {
    endpointUrl?: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    geocodeImpl?: typeof geocodeDeliveryAddress;
    origin?: OriginConfig;
    skipCache?: boolean;
  },
): Promise<InstantQuoteResponse> {
  const endpointUrl = (deps?.endpointUrl ?? process.env.INSTANT_QUOTE_API_URL ?? DEFAULT_GRAB_QUOTE_URL).trim();
  const origin = deps?.origin ?? (await resolveOriginConfig());
  const cacheKey = buildCacheKey(input, origin);
  if (!deps?.skipCache) {
    const cached = getCachedQuote(cacheKey);
    if (cached) return cached;
  }

  const fullAddress = [input.street.trim(), input.ward.trim(), input.province.trim()]
    .filter(Boolean)
    .join(", ");

  let latitude = input.latitude;
  let longitude = input.longitude;
  if (latitude === undefined || longitude === undefined) {
    const geocodeImpl = deps?.geocodeImpl ?? geocodeDeliveryAddress;
    const coords =
      (await geocodeImpl(fullAddress)) ??
      (await geocodeImpl([input.ward.trim(), input.province.trim()].filter(Boolean).join(", ")));
    if (!coords) {
      throw new InstantQuoteError("Unable to resolve delivery coordinates for instant shipping", 422);
    }
    latitude = coords.lat;
    longitude = coords.lng;
  }

  const timeoutMs = deps?.timeoutMs ?? (Number(process.env.INSTANT_QUOTE_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS);
  const fetchImpl = deps?.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchImpl(endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        serviceType: "INSTANT",
        vehicleType: "BIKE",
        paymentMethod: "CASHLESS",
        packages: [DEFAULT_SMALL_PACKAGE],
        origin,
        destination: {
          address: fullAddress || `Pinned delivery location (${latitude.toFixed(6)}, ${longitude.toFixed(6)})`,
          cityCode: origin.cityCode,
          coordinates: {
            latitude,
            longitude,
          },
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new InstantQuoteError("Unable to fetch instant shipping quote right now", 503);
  }

  if (!response.ok) {
    throw new InstantQuoteError("Unable to fetch instant shipping quote right now", 502);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new InstantQuoteError("Instant shipping quote returned an invalid response", 502);
  }

  const normalized = normalizeInstantQuotePayload(payload);
  if (!deps?.skipCache) {
    setCachedQuote(cacheKey, normalized);
  }
  return normalized;
}

export async function resolveInstantShippingFee(
  input: {
    street?: string | null;
    ward?: string | null;
    province?: string | null;
    cod?: number;
    latitude?: number | null;
    longitude?: number | null;
  },
  fallbackFee: number,
  deps?: Parameters<typeof fetchInstantShippingQuote>[1],
): Promise<{ fee: number; options: InstantQuoteOption[]; isLiveQuote: boolean }> {
  const street = input.street?.trim() ?? "";
  const ward = input.ward?.trim() ?? "";
  const province = input.province?.trim() ?? "";
  const hasCoords =
    typeof input.latitude === "number" &&
    Number.isFinite(input.latitude) &&
    typeof input.longitude === "number" &&
    Number.isFinite(input.longitude);

  if (!hasCoords && (!street || !ward || !province)) {
    return { fee: fallbackFee, options: [], isLiveQuote: false };
  }

  try {
    const quote = await fetchInstantShippingQuote(
      {
        street: street || "Pinned location",
        ward: ward || "Hồ Chí Minh",
        province: province || "Hồ Chí Minh",
        cod: Math.max(0, Math.round(Number(input.cod) || 0)),
        ...(hasCoords ? { latitude: input.latitude!, longitude: input.longitude! } : {}),
      },
      deps,
    );
    if (quote.cheapestFee !== null) {
      return {
        fee: quote.cheapestFee,
        options: quote.options,
        isLiveQuote: true,
      };
    }
  } catch {
    // Fall back to carrier configured fee when upstream quote is unavailable.
  }

  return { fee: fallbackFee, options: [], isLiveQuote: false };
}
