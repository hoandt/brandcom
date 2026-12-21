import { auth } from "@/auth"
import { safeStoreLoginRedirect } from "@/lib/auth/store-login-redirect"
import { canChangeZaloPhone, getZaloOAuthConfig } from "@/lib/auth/zalo-oauth"
import { redirect } from "next/navigation"
import { getTranslations, getLocale } from "next-intl/server"
import { ProfileClient } from "./profile-client"

export default async function ProfilePage({ searchParams }: {
  searchParams: Promise<{ verifyPhone?: string; redirectTo?: string; changePhone?: string; changePhoneError?: string }>
}) {
  const session = await auth()
  const locale = await getLocale()

  if (!session?.user?.id) {
    redirect(`/${locale}/login`)
  }

  const t = await getTranslations("Account")
  const params = await searchParams
  const wantsPhoneChange = params.changePhone === "1"
  const config = wantsPhoneChange ? getZaloOAuthConfig() : null
  const phoneChangeAuthorized = config ? await canChangeZaloPhone(config, session.user.id) : false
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
      phoneChangeAuthorized={phoneChangeAuthorized}
      phoneChangeError={params.changePhoneError === "1" || (wantsPhoneChange && !phoneChangeAuthorized)}
    />
  )
}
