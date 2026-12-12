import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/admin-access";
import { prisma } from "@/lib/prisma";
import { uploadFileToR2 } from "@/lib/r2";
import { REEL_MAX_BYTES, REEL_PREFIX, REEL_TYPE, reelDetailsSchema, type ReelDetails, type ReelMedia } from "@/lib/reels";
import { getReelsLibrary, normalizeReelUrl, reelId } from "@/lib/reels.server";
import { invalidateStorefrontProductQueries } from "@/lib/storefront-product-cache";

const localeSchema = z.enum(["vi", "en", "th"]);
const editSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  locale: localeSchema,
  details: reelDetailsSchema,
});
const failure = (code: string, status: number) => NextResponse.json({ code }, { status });

async function isAuthorized() {
  return isAdminEmail((await auth())?.user?.email);
}

async function saveReel(id: string, media: ReelMedia, details: ReelDetails, previousDescription?: string) {
  const code = `${REEL_PREFIX}${id}`;
  const { title: name, published: isActive, productIds } = details;
  const shortDescription = details.shortDescription ?? previousDescription;
  const content = {
    videoUrl: media.videoUrl,
    posterUrl: media.posterUrl,
    socialUrl: media.socialUrl,
    uploaded: media.uploaded,
    productIds,
    ...(shortDescription ? { shortDescription } : {}),
  };
  const values = { type: REEL_TYPE, name, isActive, content };

  await prisma.dynamicComponent.upsert({
    where: { code },
    create: { code, ...values },
    update: values,
  });
  invalidateStorefrontProductQueries();
  revalidatePath("/[locale]/products/[slug]", "page");
  return NextResponse.json({ id });
}

export async function GET(request: Request) {
  if (!(await isAuthorized())) return failure("unauthorized", 401);
  const result = localeSchema.safeParse(new URL(request.url).searchParams.get("locale"));
  if (!result.success) return failure("invalid", 400);
  try {
    return NextResponse.json(await getReelsLibrary(result.data), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[ADMIN_REELS_LIST]", error);
    return failure("loadError", 500);
  }
}

export async function PATCH(request: Request) {
  if (!(await isAuthorized())) return failure("unauthorized", 401);
  const result = editSchema.safeParse(await request.json().catch(() => null));
  if (!result.success) return failure("invalid", 400);
  try {
    const { id, locale, details } = result.data;
    const { reels, products } = await getReelsLibrary(locale);
    const reel = reels.find((item) => item.id === id);
    if (!reel) return failure("missing", 404);
    if (details.published && !reel.videoUrl) return failure("invalid", 400);
    const validIds = new Set(products.map((product) => product.id));
    if (details.productIds.some((id) => !validIds.has(id))) return failure("invalidTags", 422);
    return await saveReel(id, reel, details, reel.shortDescription);
  } catch (error) {
    console.error("[ADMIN_REELS_EDIT]", error);
    return failure("saveError", 500);
  }
}

export async function POST(request: Request) {
  if (!(await isAuthorized())) return failure("unauthorized", 401);
  if (Number(request.headers.get("content-length")) > REEL_MAX_BYTES + 64 * 1024) {
    return failure("tooLarge", 413);
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("video");
  if (!(file instanceof File) || file.size === 0) return failure("invalidFile", 400);
  if (file.size > REEL_MAX_BYTES) return failure("tooLarge", 413);
  const encodedDetails = form?.get("details");
  let details: unknown;
  try {
    details = JSON.parse(typeof encodedDetails === "string" ? encodedDetails : "null");
  } catch {
    return failure("invalid", 400);
  }
  const result = reelDetailsSchema.safeParse(details);
  if (!result.success) return failure("invalid", 400);

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const isMp4 = file.type === "video/mp4" && buffer.subarray(4, 8).toString("ascii") === "ftyp";
    const isWebm = file.type === "video/webm" && buffer.subarray(0, 4).toString("hex") === "1a45dfa3";
    if (!isMp4 && !isWebm) return failure("invalidFile", 400);

    const { productIds } = result.data;
    if (productIds.length) {
      const count = await prisma.product.count({ where: { id: { in: productIds } } });
      if (count !== productIds.length) return failure("invalidTags", 422);
    }
    if (!normalizeReelUrl(process.env.R2_PUBLIC_URL)) throw new Error("Missing or invalid public R2 URL");

    const sha256 = createHash("sha256").update(buffer).digest("hex");
    const key = `reels/${sha256}.${isMp4 ? "mp4" : "webm"}`;
    const url = await uploadFileToR2(buffer, file.name, file.type, key);
    const media = { videoUrl: normalizeReelUrl(url), posterUrl: "", socialUrl: "", uploaded: true };
    return await saveReel(reelId(media), media, result.data);
  } catch (error) {
    console.error("[ADMIN_REELS_UPLOAD]", error);
    return failure("saveError", 500);
  }
}
