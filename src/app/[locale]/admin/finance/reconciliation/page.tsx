import { ReconciliationClient } from "./reconciliation-client";

export default async function PaymentReconciliationPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <ReconciliationClient locale={locale} />;
}
