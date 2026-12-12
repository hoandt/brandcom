import { requireAdminPage } from "@/lib/admin-authorization";
import { financeAccessExpiry, financeAdminKey, financePinConfigured } from "@/lib/finance-access";
import { FinanceShell } from "./finance-shell";

export default async function FinanceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const user = await requireAdminPage(locale);
  const expiresAt = await financeAccessExpiry(financeAdminKey(user));
  return <FinanceShell locale={locale} expiresAt={expiresAt} configured={financePinConfigured()}>{expiresAt ? children : null}</FinanceShell>;
}
