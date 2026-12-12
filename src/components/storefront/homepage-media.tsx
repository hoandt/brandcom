import { getTranslations } from "next-intl/server"
import { getDynamicComponent } from "@/lib/dynamic-components"
import { logoMarqueeSchema } from "@/lib/homepage-media"
import { LogoMarquee } from "./logo-marquee"

export async function HomepageRetailers({ locale }: { locale: string }) {
  const [logoContent, t] = await Promise.all([
    getDynamicComponent<unknown>("logo-marquee"),
    getTranslations({ locale, namespace: "Homepage.media" }),
  ])
  const logos = logoMarqueeSchema.safeParse(logoContent)

  if (!logos.success || !logos.data.items.length) return null

  return <LogoMarquee content={logos.data} heading={logos.data.heading || t("retailers")} />
}
