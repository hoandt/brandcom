import { createHash } from "node:crypto";

export const checkoutVietQrReferencePattern = /^QR[A-F0-9]{23}$/;

export function getCheckoutVietQrReferences(content: string) {
  return new Set(Array.from(content.matchAll(/(?<![A-Z0-9])QR[A-F0-9]{23}(?![A-Z0-9])/gi), ([reference]) => reference.toUpperCase()));
}

export function getCheckoutVietQrReference(checkoutKey: string) {
  const digest = createHash("sha256").update(checkoutKey).digest("hex");
  return `QR${digest.slice(0, 23).toUpperCase()}`;
}
