import { importPKCS8, SignJWT } from "jose";
import { NextResponse } from "next/server";
import { brandConfig } from "@/lib/brand-config";
import { noStoreHeaders } from "@/lib/storefront-cache";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const siteOrigin = new URL(brandConfig.siteUrl).origin;
  const localOrigin = process.env.NODE_ENV === "development"
    && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? "");
  if (!origin || (origin !== siteOrigin && !localOrigin)) {
    return NextResponse.json({ error: "Unsupported map origin" }, { status: 403, headers: noStoreHeaders });
  }

  const teamId = process.env.MAPKIT_TEAM_ID?.trim();
  const keyId = process.env.MAPKIT_KEY_ID?.trim();
  const pem = process.env.MAPKIT_PRIVATE_KEY?.trim().replace(/\\n/g, "\n");
  if (!teamId || !/^[A-Z0-9]{10}$/.test(teamId) || !keyId || !pem) {
    return NextResponse.json({ error: "Apple Maps is unavailable" }, { status: 503, headers: noStoreHeaders });
  }

  try {
    const key = await importPKCS8(pem, "ES256");
    const token = await new SignJWT({ scope: "mapkit_js", origin })
      .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: keyId })
      .setIssuer(teamId)
      .setIssuedAt()
      .setExpirationTime("30m")
      .sign(key);
    return NextResponse.json({ token }, { headers: noStoreHeaders });
  } catch {
    return NextResponse.json({ error: "Apple Maps is unavailable" }, { status: 503, headers: noStoreHeaders });
  }
}
