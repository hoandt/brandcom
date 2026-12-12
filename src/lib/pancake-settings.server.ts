import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { environmentPancakeConfig, fetchPancake, PancakeError, type PancakeConfig } from "@/lib/pancake-api";
import { PANCAKE_SETTINGS_CODE, type PancakeIntegrations, type PancakeWarehouseSettings } from "@/lib/pancake-settings";
import { prisma } from "@/lib/prisma";
import { decryptSettingsSecret, encryptSettingsSecret } from "@/lib/server-settings-secrets";

const secretContext = "auria-pancake-shop-api-key/v1";
const shopIdSchema = z.number().int().positive().max(2147483647);
const warehouseIdSchema = z.string().min(1).max(128);
const warehouseRouting = z.object({
  links: z.array(z.object({ auriaWarehouseId: warehouseIdSchema, pancakeWarehouseId: warehouseIdSchema })).max(200),
  fallbackWarehouseId: warehouseIdSchema.nullable(),
}).refine(({ links }) => new Set(links.map(link => link.auriaWarehouseId)).size === links.length);
export const pancakeWarehouseInput = z.object({ shopId: shopIdSchema, routing: warehouseRouting });
const emptyRouting = { links: [], fallbackWarehouseId: null };
const storedSchema = z.object({
  defaultShopId: shopIdSchema.nullable(),
  shops: z.array(z.object({ shopId: shopIdSchema, encryptedToken: z.string().min(1) })),
  warehouses: z.array(pancakeWarehouseInput).default([]),
});
type StoredSettings = z.infer<typeof storedSchema>;
const emptySettings: StoredSettings = { defaultShopId: null, shops: [], warehouses: [] };
type ConfigClient = Pick<Prisma.TransactionClient, "dynamicComponent">;

export const pancakeSettingsAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("connect"), shopId: shopIdSchema, token: z.string().trim().max(1024).optional() }),
  z.object({ action: z.literal("setDefault"), shopId: shopIdSchema }),
  z.object({ action: z.literal("test"), shopId: shopIdSchema }),
]);

async function readSettings(client: ConfigClient = prisma) {
  const record = await client.dynamicComponent.findUnique({
    where: { code: PANCAKE_SETTINGS_CODE }, select: { content: true, updatedAt: true },
  });
  const parsed = record ? storedSchema.safeParse(record.content) : null;
  const stored = parsed?.success ? parsed.data : emptySettings;
  const env = parsed?.success === false ? null : environmentPancakeConfig();
  const configs = new Map<number, PancakeConfig>();
  const shops: PancakeIntegrations["shops"] = [];
  if (env && !stored.shops.some(shop => shop.shopId === env.shopId)) {
    configs.set(env.shopId, env);
    shops.push({ shopId: env.shopId, source: "environment", ready: true });
  }
  for (const shop of stored.shops) {
    const apiKey = decryptSettingsSecret(`${secretContext}/${shop.shopId}`, shop.encryptedToken);
    if (apiKey) configs.set(shop.shopId, { shopId: shop.shopId, apiKey });
    shops.push({ shopId: shop.shopId, source: "admin", ready: Boolean(apiKey) });
  }
  for (const { shopId, routing } of stored.warehouses) {
    const config = configs.get(shopId);
    if (config) config.warehouseRouting = routing;
  }
  const defaultShopId = stored.defaultShopId ?? env?.shopId ?? null;
  return { record, stored, configs, summary: { defaultShopId, shops } satisfies PancakeIntegrations };
}

export async function getPancakeConnections(client?: ConfigClient) {
  const { configs, summary } = await readSettings(client);
  return { configs, defaultShopId: summary.defaultShopId, shopIds: summary.shops.map(shop => shop.shopId) };
}

export async function getPancakeConfig(shopId?: number) {
  const { configs, defaultShopId } = await getPancakeConnections();
  const target = shopId ?? defaultShopId;
  return target === null ? null : configs.get(target) ?? null;
}

export async function getPancakeIntegrationSummary() {
  return (await readSettings()).summary;
}

export class PancakeSettingsError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function saveSettings(record: Awaited<ReturnType<typeof readSettings>>["record"], content: StoredSettings) {
  const conflict = () => new PancakeSettingsError("The integration changed. Reload and try again.", 409);
  if (record) {
    const result = await prisma.dynamicComponent.updateMany({
      where: { code: PANCAKE_SETTINGS_CODE, updatedAt: record.updatedAt },
      data: { content, updatedAt: new Date(Math.max(Date.now(), record.updatedAt.getTime() + 1)) },
    });
    if (!result.count) throw conflict();
  } else {
    try {
      await prisma.dynamicComponent.create({
        data: { code: PANCAKE_SETTINGS_CODE, name: "Pancake integrations", type: PANCAKE_SETTINGS_CODE, content },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw conflict();
      throw error;
    }
  }
}

async function listWarehouses(config: PancakeConfig) {
  const [auria, remote] = await Promise.all([
    prisma.warehouse.findMany({
      orderBy: [{ isDefault: "desc" }, { name: "asc" }, { id: "asc" }],
      select: { id: true, code: true, name: true, isActive: true, isDefault: true },
    }),
    fetchPancake(config, "/warehouses").catch(error => {
      if (error instanceof PancakeError && ["REQUEST_REJECTED", "NOT_FOUND"].includes(error.code)) {
        throw new PancakeSettingsError("Pancake rejected the warehouse request. Check the token’s warehouse access.", 422);
      }
      throw error;
    }),
  ]);
  const parsed = z.object({
    data: z.array(z.object({
      id: warehouseIdSchema,
      name: z.string(),
      allow_create_order: z.boolean().nullish(),
    })),
  }).safeParse(remote);
  if (!parsed.success) throw new PancakeSettingsError("Pancake returned an unreadable warehouse list.", 502);
  const pancake = parsed.data.data.map(row => ({ id: row.id, name: row.name, canCreateOrders: row.allow_create_order !== false }));
  return { auria, pancake, routing: config.warehouseRouting ?? emptyRouting } satisfies PancakeWarehouseSettings;
}

export async function getPancakeWarehouseSettings(shopId: number) {
  const config = await getPancakeConfig(shopId);
  if (!config) throw new PancakeSettingsError("Connect this Pancake shop first.", 409);
  return listWarehouses(config);
}

export async function savePancakeWarehouseSettings({ shopId, routing }: z.infer<typeof pancakeWarehouseInput>) {
  const { record, stored, configs } = await readSettings();
  const config = configs.get(shopId);
  if (!config) throw new PancakeSettingsError("Connect this Pancake shop first.", 409);
  const { auria, pancake } = await listWarehouses(config);
  const availableAuria = new Set(auria.map(row => row.id));
  const availablePancake = new Set(pancake.filter(row => row.canCreateOrders).map(row => row.id));
  if (routing.links.some(link => !availableAuria.has(link.auriaWarehouseId) || !availablePancake.has(link.pancakeWarehouseId)) ||
    (routing.fallbackWarehouseId && !availablePancake.has(routing.fallbackWarehouseId))) {
    throw new PancakeSettingsError("Select warehouses that exist and can receive orders in this shop.", 422);
  }
  await saveSettings(record, {
    ...stored,
    warehouses: [...stored.warehouses.filter(entry => entry.shopId !== shopId), { shopId, routing }],
  });
  return { auria, pancake, routing } satisfies PancakeWarehouseSettings;
}

async function testConnection(config: PancakeConfig) {
  try {
    const result = await fetchPancake(config, "/products/variations", {
      query: { page_size: "1", page_number: "1" },
    });
    if (!result || typeof result !== "object" || !("data" in result) || !Array.isArray(result.data)) {
      throw new PancakeError("RESPONSE_MISMATCH");
    }
  } catch (error) {
    if (error instanceof PancakeError && ["REQUEST_REJECTED", "NOT_FOUND"].includes(error.code)) {
      throw new PancakeSettingsError("Pancake rejected this shop ID or token. Check catalog access for the token.", 422);
    }
    throw new PancakeSettingsError("Could not verify the shop with Pancake. Try again shortly.", 502);
  }
}

export async function changePancakeIntegration(input: z.infer<typeof pancakeSettingsAction>) {
  const { record, stored, configs, summary } = await readSettings();
  const { shopId } = input;
  const token = input.action === "connect" ? input.token || configs.get(shopId)?.apiKey : configs.get(shopId)?.apiKey;
  if (!token) throw new PancakeSettingsError("Enter the API token for this Pancake shop.", 400);
  if (input.action === "test") {
    await testConnection({ shopId, apiKey: token });
    return summary;
  }
  if (input.action === "connect") {
    // Check the sync tables before enabling checkout routing for a new shop.
    try {
      await Promise.all([
        prisma.pancakeOrderSync.findFirst({ select: { orderId: true } }),
        prisma.pancakeVariantMapping.findFirst({ select: { auriaVariantId: true } }),
      ]);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
        throw new PancakeSettingsError("Apply the Pancake database migrations before connecting a shop.", 503);
      }
      throw error;
    }
    await testConnection({ shopId, apiKey: token });
  }

  const content: StoredSettings = input.action === "connect"
    ? {
        ...stored,
        defaultShopId: summary.defaultShopId ?? shopId,
        shops: [
          ...stored.shops.filter(shop => shop.shopId !== shopId),
          { shopId, encryptedToken: encryptSettingsSecret(`${secretContext}/${shopId}`, token) },
        ],
      }
    : { ...stored, defaultShopId: shopId };
  await saveSettings(record, content);
  return getPancakeIntegrationSummary();
}
