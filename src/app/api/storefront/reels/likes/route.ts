import { NextResponse } from "next/server";
import { z } from "zod";
import { consumeRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { getReelEntries } from "@/lib/homepage-video-feed";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { storefrontLocales } from "@/lib/storefront-seo";

const browserSchema = z.string().uuid();
const likeSchema = z.object({
  reelId: z.string().regex(/^[\da-f]{64}$/),
  browserId: browserSchema,
  locale: z.enum(storefrontLocales),
  liked: z.boolean(),
});

export async function GET(request: Request) {
  const browser = browserSchema.safeParse(request.headers.get("x-reel-browser"));
  if (!browser.success) return NextResponse.json({ error: "Invalid browser" }, { status: 400 });

  try {
    const likes = await prisma.reelLike.findMany({ where: { browserId: browser.data }, select: { reelId: true } });
    return NextResponse.json({ reelIds: likes.map(({ reelId }) => reelId) }, { headers: noStoreHeaders });
  } catch (error) {
    console.error("[REEL_LIKES]", error);
    return NextResponse.json({ error: "Unable to load likes" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  if (Number(request.headers.get("content-length")) > 512 || !request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Invalid like" }, { status: 400 });
  }
  const result = likeSchema.safeParse(await request.json().catch(() => null));
  if (!result.success) return NextResponse.json({ error: "Invalid like" }, { status: 400 });

  try {
    const { reelId, browserId, locale, liked } = result.data;
    const ip = request.headers.get("x-real-ip") ?? getClientIp(request);
    const limit = await consumeRateLimit({ namespace: "public-reel-likes", identifier: ip, limit: 120, windowMs: 60_000 });
    if (!limit.allowed) return NextResponse.json({ error: "Too many reactions" }, { status: 429 });
    if (liked && !(await getReelEntries(locale)).some(({ id }) => id === reelId)) {
      return NextResponse.json({ error: "Reel not found" }, { status: 404 });
    }

    const reaction = liked
      ? prisma.reelLike.createMany({ data: [{ reelId, browserId }], skipDuplicates: true })
      : prisma.reelLike.deleteMany({ where: { reelId, browserId } });
    const [, likes] = await prisma.$transaction([reaction, prisma.reelLike.count({ where: { reelId } })]);
    return NextResponse.json({ liked, likes }, { headers: noStoreHeaders });
  } catch (error) {
    console.error("[REEL_LIKE]", error);
    return NextResponse.json({ error: "Unable to update like" }, { status: 500 });
  }
}
