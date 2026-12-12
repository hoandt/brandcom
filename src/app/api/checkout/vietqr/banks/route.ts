import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { noStoreHeaders as headers } from "@/lib/storefront-cache";
import { getVietQrCheckoutApps } from "@/lib/vietqr-app-directory.server";
import { vietQrAppPlatform } from "@/lib/vietqr-bank-apps";

export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!(await auth())?.user?.email) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401, headers });

  const platform = vietQrAppPlatform.safeParse(new URL(request.url).searchParams.get("platform") ?? "android");
  if (!platform.success) return NextResponse.json({ error: "INVALID_PLATFORM" }, { status: 400, headers });

  try {
    return NextResponse.json({ banks: await getVietQrCheckoutApps(platform.data) }, { headers });
  } catch {
    return NextResponse.json({ error: "BANKS_UNAVAILABLE" }, { status: 503, headers });
  }
}
