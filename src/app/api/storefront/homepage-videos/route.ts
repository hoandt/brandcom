import { NextResponse } from "next/server"
import { z } from "zod"
import { getHomepageVideoFeed } from "@/lib/homepage-video-feed"

const localeSchema = z.enum(["vi", "en", "th"])

export async function GET(request: Request) {
  const locale = localeSchema.safeParse(new URL(request.url).searchParams.get("locale"))
  if (!locale.success) return NextResponse.json({ error: "Invalid locale" }, { status: 400 })
  return NextResponse.json(await getHomepageVideoFeed(locale.data), {
    headers: { "Cache-Control": "no-store" },
  })
}
