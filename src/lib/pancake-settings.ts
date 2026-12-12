export const PANCAKE_SETTINGS_CODE = "pancake-integrations";

export type PancakeIntegrations = {
  defaultShopId: number | null;
  shops: { shopId: number; source: "admin" | "environment"; ready: boolean }[];
};

export type PancakeWarehouseRouting = {
  links: { auriaWarehouseId: string; pancakeWarehouseId: string }[];
  fallbackWarehouseId: string | null;
};

export type PancakeWarehouseSettings = {
  routing: PancakeWarehouseRouting;
  auria: { id: string; code: string; name: string; isActive: boolean; isDefault: boolean }[];
  pancake: { id: string; name: string; canCreateOrders: boolean }[];
};
