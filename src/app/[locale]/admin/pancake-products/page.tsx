import { requireAdminPage } from "@/lib/admin-authorization";
import { PancakeProducts } from "./pancake-products";

export default async function PancakeProductsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdminPage(locale);
  return <PancakeProducts locale={locale} />;
}
