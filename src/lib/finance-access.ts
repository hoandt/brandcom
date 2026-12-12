import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { decode, encode } from "next-auth/jwt";
import { auth } from "@/auth";
import { getAdminApiDenial } from "@/lib/admin-access";
import { noStoreHeaders } from "@/lib/storefront-cache";

export const financeCookie = "auria.finance-access";
export const financeAccessSeconds = 30 * 60;

function financeCredentials() {
  const pin = process.env.FINANCE_PIN?.trim();
  const authSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!pin || !authSecret) return null;
  const secret = createHmac("sha256", authSecret).update("finance-access\0").update(pin).digest("hex");
  return { pin, secret };
}

export function financePinConfigured() {
  return Boolean(financeCredentials());
}

export function verifyFinancePin(pin: string) {
  const config = financeCredentials();
  if (!config) return false;
  return timingSafeEqual(createHash("sha256").update(config.pin).digest(), createHash("sha256").update(pin).digest());
}

export function financeAdminKey(user: { id?: string; email?: string | null }) {
  return JSON.stringify([user.id ?? "", user.email?.trim().toLowerCase() ?? ""]);
}

export async function issueFinanceAccess(subject: string) {
  const config = financeCredentials();
  if (!config) throw new Error("Finance PIN is not configured");
  return encode({ token: { sub: subject }, secret: config.secret, salt: financeCookie, maxAge: financeAccessSeconds });
}

export async function financeAccessExpiry(subject: string) {
  const config = financeCredentials();
  if (!config) return null;
  const token = (await cookies()).get(financeCookie)?.value;
  if (!token) return null;
  const session = await decode({ token, secret: config.secret, salt: financeCookie }).catch(() => null);
  const expiresAt = (session?.exp ?? 0) * 1000;
  return session?.sub === subject && expiresAt > Date.now() ? expiresAt : null;
}

export async function requireFinanceApi() {
  const user = (await auth())?.user;
  const denial = getAdminApiDenial(user);
  if (denial) return denial;
  if (await financeAccessExpiry(financeAdminKey(user!))) return null;
  return Response.json({ error: "financeLocked" }, { status: 403, headers: noStoreHeaders });
}
