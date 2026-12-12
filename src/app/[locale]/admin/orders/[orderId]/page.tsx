import { OrderInvoiceClient } from "./order-invoice-client";

export default async function AdminOrderDetailPage({ params }: {
  params: Promise<{ locale: string; orderId: string }>;
}) {
  const { locale, orderId } = await params;
  return <OrderInvoiceClient locale={locale} orderId={orderId} />;
}
