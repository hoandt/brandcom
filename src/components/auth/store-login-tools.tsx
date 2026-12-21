"use client"

import { useState } from "react"
import { ShieldCheck } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { useRouter } from "next/navigation"

import { ZaloLoginDialog } from "@/components/auth/zalo-login-dialog"
import { Button } from "@/components/ui/button"

export { PhonePasswordLoginForm } from "@/components/auth/phone-password-login-form"

export function ZaloOtpLoginButton({
  redirectTo,
  initialOpen = false,
}: {
  redirectTo?: string
  initialOpen?: boolean
}) {
  const t = useTranslations("Login")
  const locale = useLocale()
  const router = useRouter()
  const [open, setOpen] = useState(initialOpen)

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-12 w-full rounded-lg text-xs font-semibold uppercase tracking-wider"
        onClick={() => setOpen(true)}
      >
        <ShieldCheck className="size-4" aria-hidden="true" />
        {t("continueWithZaloOtp")}
      </Button>
      <ZaloLoginDialog
        open={open}
        onOpenChange={setOpen}
        onSuccess={() => {
          router.push(redirectTo || `/${locale}/account`)
          router.refresh()
        }}
      />
    </>
  )
}
