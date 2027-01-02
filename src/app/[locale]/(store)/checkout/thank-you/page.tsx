import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { orderDetailsPath } from "@/lib/checkout-confirmation";
import { CheckoutVietQrOrder } from "@/components/checkout/checkout-vietqr-order";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function ThankYouPage({ params, searchParams }: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ orderId?: string; paymentOrder?: string; orderNumber?: string }>;
}) {
  const [{ locale }, { orderId, paymentOrder, orderNumber }] = await Promise.all([params, searchParams]);
  if (paymentOrder) return <CheckoutVietQrOrder id={paymentOrder} />;
  if (!orderId || !orderNumber) redirect(`/${locale}/account/orders`);
  const t = await getTranslations("Checkout");
  return (
    <section className="mx-auto grid min-h-[55dvh] max-w-sm content-center gap-3 px-4 text-center">
      <h1 className="text-xl font-semibold">{t("orderPlaced")}</h1>
      <p className="break-words text-sm text-muted-foreground">{t("orderConfirmationNumber", { number: orderNumber })}</p>
      <Button render={<Link href={orderDetailsPath(locale, orderId)} replace prefetch={false} />}>{t("viewPlacedOrder")}</Button>
    </section>
  );
}
