import { NextResponse } from "next/server";
import { z } from "zod";
import { consumeRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { getReelEntries } from "@/lib/homepage-video-feed";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { storefrontLocales } from "@/lib/storefront-seo";

const viewSchema = z.object({
  reelId: z.string().regex(/^[\da-f]{64}$/),
  viewerId: z.string().uuid(),
  locale: z.enum(storefrontLocales),
});

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  if (Number(request.headers.get("content-length")) > 512 || !request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Invalid view" }, { status: 400 });
  }
  const result = viewSchema.safeParse(await request.json().catch(() => null));
  if (!result.success) return NextResponse.json({ error: "Invalid view" }, { status: 400 });

  try {
    const { reelId, viewerId, locale } = result.data;
    const ip = request.headers.get("x-real-ip") ?? getClientIp(request);
    const limit = await consumeRateLimit({ namespace: "public-reel-views", identifier: ip, limit: 300, windowMs: 60_000 });
    if (!limit.allowed) return NextResponse.json({ error: "Too many views" }, { status: 429 });
    if (!(await getReelEntries(locale)).some(({ id, videoUrl }) => id === reelId && videoUrl)) {
      return NextResponse.json({ error: "Reel not found" }, { status: 404 });
    }
    await prisma.reelView.createMany({ data: [{ reelId, viewerId }], skipDuplicates: true });
    if (request.headers.get("accept") === "application/json") {
      const views = await prisma.reelView.count({ where: { reelId } });
      return NextResponse.json({ views }, { headers: noStoreHeaders });
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error("[REEL_VIEW]", error);
    return NextResponse.json({ error: "Unable to record view" }, { status: 500 });
  }
}
