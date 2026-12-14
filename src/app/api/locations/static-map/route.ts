import { NextResponse } from "next/server";
import {
  getAppleMapKitCredentials,
  parseStaticMapParams,
  signAppleMapSnapshotUrl,
} from "@/lib/apple-map-snapshot.server";
import { noStoreHeaders } from "@/lib/storefront-cache";

const SNAPSHOT_CACHE_HEADERS = {
  "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const params = parseStaticMapParams(searchParams);
  if (!params) {
    return NextResponse.json({ error: "Invalid map coordinates" }, { status: 400, headers: noStoreHeaders });
  }

  const credentials = getAppleMapKitCredentials();
  if (!credentials) {
    return NextResponse.json({ error: "Apple Maps snapshot unavailable" }, { status: 503, headers: noStoreHeaders });
  }

  try {
    const signedUrl = signAppleMapSnapshotUrl(params, credentials);
    const upstream = await fetch(signedUrl, {
      next: { revalidate: 86400 },
    });

    if (!upstream.ok) {
      return NextResponse.json({ error: "Apple Maps snapshot unavailable" }, { status: 503, headers: noStoreHeaders });
    }

    const contentType = upstream.headers.get("content-type") || "image/png";
    if (!contentType.startsWith("image/")) {
      return NextResponse.json({ error: "Invalid map snapshot response" }, { status: 502, headers: noStoreHeaders });
    }

    const imageBuffer = await upstream.arrayBuffer();
    return new Response(imageBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        ...SNAPSHOT_CACHE_HEADERS,
      },
    });
  } catch {
    return NextResponse.json({ error: "Apple Maps snapshot unavailable" }, { status: 503, headers: noStoreHeaders });
  }
}
