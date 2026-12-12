import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

function encryptionKey(context: string) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Settings encryption is unavailable");
  return createHmac("sha256", secret).update(context).digest();
}

export function encryptSettingsSecret(context: string, value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(context), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

export function decryptSettingsSecret(context: string, value: string) {
  try {
    const payload = Buffer.from(value, "base64url");
    const cipher = createDecipheriv("aes-256-gcm", encryptionKey(context), payload.subarray(0, 12));
    cipher.setAuthTag(payload.subarray(12, 28));
    return Buffer.concat([cipher.update(payload.subarray(28)), cipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
