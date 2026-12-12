import { requireAdminPage } from "@/lib/admin-authorization";
import { IntegrationsClient } from "./integrations-client";

export default async function IntegrationsPage({ params, searchParams }: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ warehouseShop?: string; warehouseId?: string; orderId?: string }>;
}) {
  const [{ locale }, { warehouseShop, warehouseId, orderId }] = await Promise.all([params, searchParams]);
  await requireAdminPage(locale);
  const initialWarehouseShop = warehouseShop && /^\d{1,10}$/.test(warehouseShop) ? Number(warehouseShop) : undefined;
  const focus = warehouseId && /^[a-zA-Z0-9_-]{1,128}$/.test(warehouseId) ? warehouseId : undefined;
  const returnHref = orderId && /^[a-zA-Z0-9_-]{1,128}$/.test(orderId) ? `/${locale}/admin/orders/${orderId}` : undefined;
  return <IntegrationsClient key={`${initialWarehouseShop}:${focus}:${returnHref}`} locale={locale}
    initialWarehouseShop={initialWarehouseShop} initialWarehouseFocus={focus} returnHref={returnHref} />;
}
