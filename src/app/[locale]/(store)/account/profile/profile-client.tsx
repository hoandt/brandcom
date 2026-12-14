"use client"

import { useQuery } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { CheckoutSection, CheckoutSectionHeader } from "@/components/checkout/checkout-layout"
import { AccountForm } from "../account-form"

interface ProfileClientProps {
  sessionName?: string | null
  locale: string
  title: string
}

export function ProfileClient({ sessionName, locale, title }: ProfileClientProps) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["user-profile"],
    queryFn: async () => {
      const res = await fetch("/api/user/profile")
      if (!res.ok) throw new Error("Failed to fetch profile")
      return res.json()
    },
    refetchOnWindowFocus: false,
    staleTime: 1000 * 60 * 5, // 5 minutes cache
  })

  return (
    <div>
      <CheckoutSectionHeader label={title} />
      <CheckoutSection className="p-4 sm:p-5">
        {isLoading ? (
          <div className="flex justify-center items-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-primary/70" />
          </div>
        ) : isError || !data?.user ? (
          <div className="py-6 text-center text-xs text-destructive">
            Failed to load profile. Please try refreshing.
          </div>
        ) : (
          <div className="space-y-4">
            <AccountForm
              user={data.user}
              sessionName={sessionName}
              locale={locale}
            />
          </div>
        )}
      </CheckoutSection>
    </div>
  )
}
