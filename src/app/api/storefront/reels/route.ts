import { NextResponse } from "next/server";
import { z } from "zod";
import { getStorefrontReels } from "@/lib/homepage-video-feed";
import { storefrontLocales } from "@/lib/storefront-seo";

export async function GET(request: Request) {
  const locale = z.enum(storefrontLocales).safeParse(new URL(request.url).searchParams.get("locale"));
  if (!locale.success) return NextResponse.json({ error: "Invalid locale" }, { status: 400 });

  try {
    return NextResponse.json(await getStorefrontReels(locale.data), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[STOREFRONT_REELS]", error);
    return NextResponse.json({ error: "Unable to load reels" }, { status: 500 });
  }
}
