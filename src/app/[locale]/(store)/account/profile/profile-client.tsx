"use client"

import { useEffect, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslations } from "next-intl"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { ZaloLoginDialog } from "@/components/auth/zalo-login-dialog"
import { CheckoutSection, CheckoutSectionHeader } from "@/components/checkout/checkout-layout"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { AccountForm } from "../account-form"

interface ProfileClientProps {
  userId: string
  sessionName?: string | null
  locale: string
  title: string
  phoneVerificationRedirect: string | null
  phoneChangeAuthorized: boolean
  phoneChangeError: boolean
}

interface ProfileResponse {
  user: {
    name: string | null
    email: string | null
    phone: string | null
    password: string | null
    canVerifyZaloPhone: boolean
    canChangeZaloPhone: boolean
  }
}

export function ProfileClient({
  userId, sessionName, locale, title, phoneVerificationRedirect, phoneChangeAuthorized, phoneChangeError,
}: ProfileClientProps) {
  const t = useTranslations("Account")
  const zaloT = useTranslations("ZaloLogin")
  const router = useRouter()
  const queryClient = useQueryClient()
  const [phoneDialogOpen, setPhoneDialogOpen] = useState(Boolean(phoneVerificationRedirect) || phoneChangeAuthorized)
  const queryKey = ["user-profile", userId] as const
  const { data, isPending, isError, refetch } = useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<ProfileResponse> => {
      const res = await fetch("/api/user/profile", { signal, cache: "no-store" })
      if (!res.ok) throw new Error("Failed to fetch profile")
      return res.json()
    },
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000,
  })

  const canVerifyPhone = Boolean(data?.user.canVerifyZaloPhone)
  const showPhoneChange = phoneChangeAuthorized && Boolean(data?.user.canChangeZaloPhone)
  const phoneChangeHref = data?.user.canChangeZaloPhone
    ? `/api/auth/zalo/start?${new URLSearchParams({ locale, changePhone: "1" })}`
    : undefined
  const shouldContinue = Boolean(phoneVerificationRedirect && data && !canVerifyPhone)
  useEffect(() => {
    if (shouldContinue && phoneVerificationRedirect) router.replace(phoneVerificationRedirect)
  }, [phoneVerificationRedirect, router, shouldContinue])

  function onPhoneDialogOpenChange(open: boolean) {
    setPhoneDialogOpen(open)
    if (!open && phoneVerificationRedirect) router.replace(phoneVerificationRedirect)
    else if (!open && showPhoneChange) router.replace(`/${locale}/account/profile`)
  }

  return (
    <div>
      <CheckoutSectionHeader label={title} />
      <CheckoutSection className="p-4 sm:p-5">
        {phoneChangeError && (
          <p role="alert" className="mb-4 text-sm text-destructive">{zaloT("errors.PHONE_CHANGE_REAUTH_REQUIRED")}</p>
        )}
        {isPending || shouldContinue ? (
          <div className="grid gap-4 sm:grid-cols-2" aria-busy="true" aria-label={t("profileLoading")}>
            <Skeleton className="h-12 rounded-sm" />
            <Skeleton className="h-12 rounded-sm" />
            <Skeleton className="h-12 rounded-sm sm:col-span-2" />
          </div>
        ) : isError || !data?.user ? (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-destructive">{t("profileLoadError")}</p>
            <Button variant="outline" onClick={() => void refetch()}>{t("profileRetry")}</Button>
            {phoneVerificationRedirect && (
              <Link href={phoneVerificationRedirect} replace className="text-sm font-semibold text-primary underline">
                {zaloT("skipPhoneVerification")}
              </Link>
            )}
          </div>
        ) : (
          <AccountForm
            user={data.user}
            sessionName={sessionName}
            locale={locale}
            onAddPhone={canVerifyPhone ? () => setPhoneDialogOpen(true) : undefined}
            phoneChangeHref={phoneChangeHref}
          />
        )}
      </CheckoutSection>
      {(canVerifyPhone || showPhoneChange) && (
        <ZaloLoginDialog
          accountPhone={showPhoneChange ? "change" : "add"}
          open={phoneDialogOpen}
          onOpenChange={onPhoneDialogOpenChange}
          onSuccess={() => queryClient.invalidateQueries({ queryKey })}
        />
      )}
    </div>
  )
}
