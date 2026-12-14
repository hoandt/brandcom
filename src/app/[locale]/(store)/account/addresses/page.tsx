import { auth } from "@/auth"
import { redirect } from "next/navigation"
import { getTranslations, getLocale } from "next-intl/server"
import { prisma } from "@/lib/prisma"
import { MapPin, Phone, Plus } from "lucide-react"
import { CheckoutSection, CheckoutSectionHeader } from "@/components/checkout/checkout-layout"
import { Button } from "@/components/ui/button"

export default async function AddressesPage() {
  const session = await auth()
  const locale = await getLocale()

  if (!session?.user?.id) {
    redirect(`/${locale}/login`)
  }

  const t = await getTranslations("Account")

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    include: { addresses: true }
  })

  return (
    <div>
      <CheckoutSectionHeader
        label={t("sidebarAddresses")}
        action={
          <Button size="xs" className="rounded-full text-xs font-medium">
            <Plus className="size-3.5 mr-1" /> Add New
          </Button>
        }
      />

      <CheckoutSection className="flex min-h-[360px] flex-col p-4 sm:p-5">
        {user?.addresses.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8 opacity-50">
            <MapPin className="w-12 h-12 mb-3 text-muted-foreground" />
            <p className="text-muted-foreground uppercase tracking-widest text-xs">No addresses found.</p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {user?.addresses.map((address) => (
              <div key={address.id} className="border border-border/70 rounded-[10px] p-4 flex flex-col relative bg-card">
                {address.isDefault && (
                  <span className="absolute top-4 right-4 text-[10px] font-medium uppercase tracking-wider text-primary bg-primary/10 px-2 py-0.5 rounded">
                    Default
                  </span>
                )}
                <div className="font-semibold text-base mb-1.5 text-foreground">{address.name}</div>
                <div className="text-xs text-muted-foreground flex items-center gap-2 mb-1">
                  <Phone className="w-3.5 h-3.5" /> {address.phone}
                </div>
                <div className="text-xs text-muted-foreground flex items-start gap-2 mb-4">
                  <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span className="leading-relaxed">
                    {address.address}<br/>
                    {address.wardName}, {address.districtName}<br/>
                    {address.provinceName}
                  </span>
                </div>

                <div className="mt-auto pt-3 border-t border-border/60 flex items-center gap-5">
                  <button className="text-xs font-medium text-muted-foreground hover:text-primary transition-colors">
                    Edit
                  </button>
                  <button className="text-xs font-medium text-muted-foreground hover:text-destructive transition-colors">
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CheckoutSection>
    </div>
  )
}
