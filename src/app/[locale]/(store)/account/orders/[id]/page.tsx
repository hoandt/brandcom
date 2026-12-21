import { auth } from "@/auth"
import { getZaloOAuthConfig } from "@/lib/auth/zalo-oauth"
import { redirect } from "next/navigation"
import { OrderDetailsClient } from "./order-details-client"

export default async function OrderDetailsPage({
  params
}: {
  params: Promise<{ locale: string, id: string }>
}) {
  const { locale, id } = await params;
  const session = await auth()

  if (!session?.user?.id) {
    redirect(`/${locale}/login`)
  }

  return <OrderDetailsClient id={id} locale={locale} hasZaloWebLogin={Boolean(getZaloOAuthConfig())} />
}
