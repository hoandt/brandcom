import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/admin-authorization";
import { noStoreHeaders as headers } from "@/lib/storefront-cache";
import { getSwiftHubTokenVersion, revokeSwiftHubToken, rotateSwiftHubToken } from "@/lib/swifthub-order-token";

const input = z.object({ version: z.string().uuid().nullable() }).strict();
const failure = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

export async function GET() {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    return NextResponse.json(await getSwiftHubTokenVersion(), { headers });
  } catch {
    return failure("unavailable", 503);
  }
}

async function changeToken(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  if (!request.headers.get("content-type")?.startsWith("application/json")) return failure("invalid", 415);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return failure("invalid", 400);
  try {
    const { version } = parsed.data;
    if (request.method === "DELETE") {
      if (!version || !await revokeSwiftHubToken(version)) return failure("conflict", 409);
      return NextResponse.json({ version: null }, { headers });
    }
    const result = await rotateSwiftHubToken(version);
    return result ? NextResponse.json(result, { headers }) : failure("conflict", 409);
  } catch {
    return failure("unavailable", 503);
  }
}

export const POST = changeToken;
export const DELETE = changeToken;
