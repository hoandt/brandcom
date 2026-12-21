import { auth } from "@/auth"
import { safeStoreLoginRedirect } from "@/lib/auth/store-login-redirect"
import { redirect } from "next/navigation"
import { getTranslations, getLocale } from "next-intl/server"
import { ProfileClient } from "./profile-client"

export default async function ProfilePage({ searchParams }: {
  searchParams: Promise<{ verifyPhone?: string; redirectTo?: string }>
}) {
  const session = await auth()
  const locale = await getLocale()

  if (!session?.user?.id) {
    redirect(`/${locale}/login`)
  }

  const t = await getTranslations("Account")
  const params = await searchParams
  const phoneVerificationRedirect = params.verifyPhone === "1"
    ? safeStoreLoginRedirect(params.redirectTo, locale)
    : null

  return (
    <ProfileClient
      userId={session.user.id}
      sessionName={session.user.name}
      locale={locale}
      title={t("profileInfo")}
      phoneVerificationRedirect={phoneVerificationRedirect}
    />
  )
}
