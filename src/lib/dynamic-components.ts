import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { PANCAKE_SETTINGS_CODE } from "@/lib/pancake-settings";
import { isOrderNotificationChannelCode } from "@/lib/order-notification-channels";
import { invalidateStorefrontCache, storefrontCache } from "@/lib/storefront-cache";

export type ComponentData<T = any> = T;

export type FeaturedProductsComponent = {
  title: string;
  subtitle: string;
  displayType: 'latest' | 'manual';
  productIds: string[];
  order?: number;
};

const globalForDynamicComponents = globalThis as unknown as {
  __dynamicComponentsCache?: Record<string, { data: any; expiresAt: number }>;
};

const getCachedComponents = () =>
  globalForDynamicComponents.__dynamicComponentsCache ??
  (globalForDynamicComponents.__dynamicComponentsCache = {});

const CACHE_TTL_MS = process.env.NODE_ENV === "development" ? 0 : 5 * 60_000; // 5 minutes in-memory cache in production

export function invalidateDynamicComponentCache(code?: string) {
  invalidateStorefrontCache("components:type:");
  const cache = getCachedComponents();
  if (code) {
    delete cache[code];
  } else {
    globalForDynamicComponents.__dynamicComponentsCache = {};
  }
}

const loadDynamicComponent = cache(async (code: string) => {
  const now = Date.now();
  const cachedComponents = getCachedComponents();
  const cached = cachedComponents[code];

  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  try {
    if (!prisma || !prisma.dynamicComponent) {
      return null;
    }

    const component = await prisma.dynamicComponent.findUnique({
      where: { code },
      select: { content: true, isActive: true },
    });

    const data = component?.isActive ? component.content : null;
    cachedComponents[code] = { data, expiresAt: now + CACHE_TTL_MS };
    return data;
  } catch (error) {
    console.error(`[GET_DYNAMIC_COMPONENT_ERROR:${code}]`, error);
    return null;
  }

  return null;
});

export async function getDynamicComponent<T = any>(code: string): Promise<T | null> {
  if (code === PANCAKE_SETTINGS_CODE || isOrderNotificationChannelCode(code)) return null;
  return await loadDynamicComponent(code) as T | null;
}

export async function getDynamicComponentsByType<T = any>(type: string, cacheSeconds = 0): Promise<{code: string, data: T}[]> {
  if (type === PANCAKE_SETTINGS_CODE || isOrderNotificationChannelCode(type)) return [];
  try {
    if (!prisma || !prisma.dynamicComponent) {
      return [];
    }

    const components = await storefrontCache(`components:type:${type}`, cacheSeconds, () =>
      prisma.dynamicComponent.findMany({
        where: { type, isActive: true },
        select: { code: true, content: true },
      }),
    );

    return components.map(c => ({
      code: c.code,
      data: c.content as unknown as T
    }));
  } catch (error) {
    console.error(`[GET_DYNAMIC_COMPONENTS_BY_TYPE_ERROR:${type}]`, error);
    return [];
  }
}
