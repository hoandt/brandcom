import { requireAdminPage } from "@/lib/admin-authorization";
import { OrdersClient } from "./orders-client";

export default async function AdminOrdersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdminPage(locale);
  return <OrdersClient locale={locale} />;
}
