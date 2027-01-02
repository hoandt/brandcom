import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { DEFAULT_TENANT_ID } from "@/lib/store-settings";

export function presentedTokenDigest(authorization: string | null) {
  const match = /^Bearer (sh_orders_[A-Za-z0-9_-]{43})$/i.exec(authorization ?? "");
  return match ? createHash("sha256").update(match[1]).digest() : null;
}

export function matchesTokenDigest(provided: Buffer, stored: string | undefined) {
  if (!stored || !/^[a-f0-9]{64}$/.test(stored)) return false;
  return timingSafeEqual(provided, Buffer.from(stored, "hex"));
}

export async function getSwiftHubTokenVersion() {
  const record = await prisma.swiftHubOrderCredential.findUnique({
    where: { tenantId: DEFAULT_TENANT_ID }, select: { version: true },
  });
  return { version: record?.version ?? null };
}

export async function rotateSwiftHubToken(previousVersion: string | null) {
  const token = `sh_orders_${randomBytes(32).toString("base64url")}`;
  const data = { digest: createHash("sha256").update(token).digest("hex"), version: randomUUID() };
  if (previousVersion) {
    const changed = await prisma.swiftHubOrderCredential.updateMany({
      where: { tenantId: DEFAULT_TENANT_ID, version: previousVersion }, data,
    });
    if (!changed.count) return null;
  } else {
    const created = await prisma.swiftHubOrderCredential.createMany({
      data: [{ tenantId: DEFAULT_TENANT_ID, ...data }], skipDuplicates: true,
    });
    if (!created.count) return null;
  }
  return { version: data.version, token };
}

export async function revokeSwiftHubToken(version: string) {
  const result = await prisma.swiftHubOrderCredential.deleteMany({ where: { tenantId: DEFAULT_TENANT_ID, version } });
  return result.count === 1;
}
