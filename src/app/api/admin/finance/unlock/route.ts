import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { getAdminApiDenial } from "@/lib/admin-access";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { financeAccessSeconds, financeAdminKey, financeCookie, financePinConfigured, issueFinanceAccess, verifyFinancePin } from "@/lib/finance-access";
import { noStoreHeaders } from "@/lib/storefront-cache";

const input = z.strictObject({ pin: z.string().min(1).max(128) });
const cookieOptions = { httpOnly: true, sameSite: "strict", path: "/", secure: process.env.NODE_ENV === "production" } as const;

function error(code: string, status: number, retryAfter?: number) {
  return NextResponse.json({ error: code }, { status, headers: { ...noStoreHeaders, ...(retryAfter && { "Retry-After": String(retryAfter) }) } });
}

export async function POST(request: Request) {
  const user = (await auth())?.user;
  const denial = getAdminApiDenial(user);
  if (denial) return denial;
  if (request.headers.get("sec-fetch-site") === "cross-site" || request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return error("invalidRequest", 400);
  }
  if (!financePinConfigured()) return error("notConfigured", 503);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error("invalidRequest", 400);

  try {
    const subject = financeAdminKey(user!);
    const bucket = await consumeRateLimit({ namespace: "finance-pin", identifier: subject, limit: 8, windowMs: 15 * 60_000 });
    if (!bucket.allowed) return error("rateLimited", 429, bucket.retryAfterSeconds);
    if (!verifyFinancePin(parsed.data.pin)) return error("invalidPin", 403);
    const response = NextResponse.json({ unlocked: true }, { headers: noStoreHeaders });
    response.cookies.set(financeCookie, await issueFinanceAccess(subject), { ...cookieOptions, maxAge: financeAccessSeconds });
    return response;
  } catch {
    return error("unlockFailed", 503);
  }
}

export async function DELETE(request: Request) {
  const denial = getAdminApiDenial((await auth())?.user);
  if (denial) return denial;
  if (request.headers.get("sec-fetch-site") === "cross-site") return error("invalidRequest", 400);
  const response = NextResponse.json({ unlocked: false }, { headers: noStoreHeaders });
  response.cookies.set(financeCookie, "", { ...cookieOptions, maxAge: 0 });
  return response;
}
