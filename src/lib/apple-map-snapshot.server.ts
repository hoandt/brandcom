import { createSign } from "node:crypto";

const APPLE_SNAPSHOT_HOST = "https://snapshot.apple-mapkit.com";
const APPLE_SNAPSHOT_PATH = "/api/v1/snapshot";

const ALLOWED_LANGS = new Set(["vi-VN", "en-US", "th-TH"]);

export interface AppleMapSnapshotParams {
  lat: number;
  lng: number;
  width: number;
  height: number;
  zoom: number;
  lang: string;
}

export interface AppleMapKitCredentials {
  teamId: string;
  keyId: string;
  privateKeyPem: string;
}

function clampInt(value: string | null, fallback: number, min: number, max: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function roundCoordinate(value: number): number {
  return Math.round(value * 100_000) / 100_000;
}

export function localeToAppleMapLang(locale: string): string {
  const normalized = locale.trim().toLowerCase();
  if (normalized.startsWith("vi")) return "vi-VN";
  if (normalized.startsWith("th")) return "th-TH";
  return "en-US";
}

export function parseStaticMapParams(searchParams: URLSearchParams): AppleMapSnapshotParams | null {
  const rawLat = searchParams.get("lat");
  const rawLng = searchParams.get("lng");
  if (!rawLat || !rawLng) return null;

  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }

  const rawLang = searchParams.get("lang")?.trim() ?? "";
  const lang = ALLOWED_LANGS.has(rawLang) ? rawLang : "vi-VN";

  return {
    lat: roundCoordinate(lat),
    lng: roundCoordinate(lng),
    width: clampInt(searchParams.get("w"), 640, 200, 640),
    height: clampInt(searchParams.get("h"), 160, 100, 640),
    zoom: clampInt(searchParams.get("z"), 16, 12, 19),
    lang,
  };
}

export function getAppleMapKitCredentials(): AppleMapKitCredentials | null {
  const teamId = process.env.MAPKIT_TEAM_ID?.trim();
  const keyId = process.env.MAPKIT_KEY_ID?.trim();
  const privateKeyPem = process.env.MAPKIT_PRIVATE_KEY?.trim().replace(/\\n/g, "\n");

  if (!teamId || !/^[A-Z0-9]{10}$/.test(teamId) || !keyId || !privateKeyPem) {
    return null;
  }

  return { teamId, keyId, privateKeyPem };
}

export function signAppleMapSnapshotUrl(
  params: AppleMapSnapshotParams,
  credentials: AppleMapKitCredentials,
): string {
  const query = new URLSearchParams({
    center: `${params.lat},${params.lng}`,
    z: String(params.zoom),
    size: `${params.width}x${params.height}`,
    scale: "2",
    t: "standard",
    colorScheme: "light",
    lang: params.lang,
    teamId: credentials.teamId,
    keyId: credentials.keyId,
  });

  const requestPath = `${APPLE_SNAPSHOT_PATH}?${query.toString()}`;
  const signer = createSign("SHA256");
  signer.update(requestPath);
  signer.end();
  const signature = signer
    .sign({ key: credentials.privateKeyPem, dsaEncoding: "ieee-p1363" })
    .toString("base64url");

  return `${APPLE_SNAPSHOT_HOST}${requestPath}&signature=${signature}`;
}
