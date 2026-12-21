import { signIn } from "@/auth"
import {
  PhonePasswordLoginForm,
  ZaloOtpLoginButton,
} from "@/components/auth/store-login-tools"
import { Button } from "@/components/ui/button"
import { safeStoreLoginRedirect } from "@/lib/auth/store-login-redirect"
import { getZaloOAuthConfig } from "@/lib/auth/zalo-oauth"
import { MessageCircleMore } from "lucide-react"
import { getTranslations } from "next-intl/server"

export default async function LoginPage(props: {
  searchParams: Promise<{ redirectTo?: string; zaloError?: string }>
  params: Promise<{ locale: string }>
}) {
  const searchParams = await props.searchParams
  const { locale } = await props.params
  const t = await getTranslations({ locale, namespace: "Login" })
  const redirectTo = safeStoreLoginRedirect(searchParams.redirectTo, locale)
  const isVietnameseMarket = locale === "vi"
  const hasGoogle = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
  )
  const hasApple = Boolean(
    process.env.NEXT_PUBLIC_APPLE_CLIENT_ID &&
      process.env.APPLE_TEAM_ID &&
      process.env.APPLE_KEY_ID &&
      process.env.APPLE_PRIVATE_KEY,
  )
  const hasZalo = Boolean(getZaloOAuthConfig())
  const hasSocialProvider = hasGoogle || hasApple || hasZalo
  const zaloUnavailable = searchParams.zaloError === "unavailable" || searchParams.zaloError === "region"
  const openZaloOtp = zaloUnavailable && Boolean(process.env.ZALO_OTP_SERVICE_URL?.trim())

  return (
    <div className="container mx-auto max-w-md px-4 py-24">
      <div className="mb-8 text-center">
        <h1 className="mb-2 font-heading text-3xl uppercase tracking-widest">
          {t("title")}
        </h1>
        <p className="text-sm font-light text-muted-foreground">
          {t("description")}
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {(searchParams.zaloError === "1" || zaloUnavailable) && (
          <p role="alert" className="text-center text-sm text-destructive">
            {t(zaloUnavailable ? "zaloWebUnavailable" : "zaloSignInError")}
          </p>
        )}

        {isVietnameseMarket ? (
          <>
            <PhonePasswordLoginForm redirectTo={redirectTo} />
            <div className="relative my-3">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-xs uppercase tracking-widest">
                <span className="bg-background px-2 text-muted-foreground">
                  {t("orContinueWith")}
                </span>
              </div>
            </div>
          </>
        ) : (
          <>
            {hasGoogle && (
              <form
                action={async () => {
                  "use server"
                  await signIn("google", { redirectTo })
                }}
              >
                <Button
                  type="submit"
                  variant="outline"
                  className="h-12 w-full rounded-lg text-xs font-semibold uppercase tracking-wider"
                >
                  {t("continueWithGoogle")}
                </Button>
              </form>
            )}

            {hasApple && (
              <form
                action={async () => {
                  "use server"
                  await signIn("apple", { redirectTo })
                }}
              >
                <Button
                  type="submit"
                  variant="outline"
                  className="h-12 w-full rounded-lg text-xs font-semibold uppercase tracking-wider"
                >
                  {t("continueWithApple")}
                </Button>
              </form>
            )}

            {!hasSocialProvider && (
              <p className="rounded-lg border border-border/75 p-3.5 text-center text-xs text-muted-foreground">
                {t("socialUnavailable")}
              </p>
            )}
          </>
        )}

        {hasZalo && (
          <form action="/api/auth/zalo/start" method="get">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="redirectTo" value={redirectTo} />
            <Button
              type="submit"
              variant="outline"
              className="h-12 w-full rounded-sm text-xs font-semibold uppercase tracking-wider"
            >
              <MessageCircleMore className="size-4" aria-hidden="true" />
              {t("continueWithZalo")}
            </Button>
          </form>
        )}

        {(isVietnameseMarket || openZaloOtp) && <ZaloOtpLoginButton redirectTo={redirectTo} initialOpen={openZaloOtp} />}
      </div>
    </div>
  )
}
