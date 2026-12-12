import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { resolveDeliveryAddress, searchDeliveryAddresses } from "@/lib/apple-address-search";
import { noStoreHeaders } from "@/lib/storefront-cache";

const querySchema = z.object({
  q: z.string().trim().min(3).max(160),
  area: z.string().trim().max(160),
});

function respond(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: noStoreHeaders });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query = querySchema.safeParse({ q: params.get("q"), area: params.get("area") ?? "" });
  if (!query.success) return respond({ error: "Invalid address query" }, 400);
  if (!(await auth())?.user?.id) return respond({ error: "Unauthorized" }, 401);

  try {
    return respond({ data: await searchDeliveryAddresses(query.data.q, query.data.area, request.signal) });
  } catch {
    return respond({ error: "Address search is unavailable" }, 503);
  }
}

export async function POST(request: Request) {
  if (!(await auth())?.user?.id) return respond({ error: "Unauthorized" }, 401);
  const choice = z.object({ completionUrl: z.string().max(4096), street: z.string().trim().min(1).max(255) })
    .safeParse(await request.json().catch(() => null));
  if (!choice.success) return respond({ error: "Invalid address selection" }, 400);

  try {
    const coordinates = await resolveDeliveryAddress(choice.data.completionUrl, choice.data.street, request.signal);
    return coordinates ? respond({ data: coordinates }) : respond({ error: "Address position not found" }, 404);
  } catch {
    return respond({ error: "Address search is unavailable" }, 503);
  }
}
