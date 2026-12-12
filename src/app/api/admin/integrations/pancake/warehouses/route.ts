import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/admin-authorization";
import { getPancakeWarehouseSettings, pancakeWarehouseInput, PancakeSettingsError, savePancakeWarehouseSettings } from "@/lib/pancake-settings.server";
import { noStoreHeaders } from "@/lib/storefront-cache";

function response(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: noStoreHeaders });
}

export async function GET(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const shopId = z.coerce.number().int().positive().max(2147483647).safeParse(new URL(request.url).searchParams.get("shopId"));
  if (!shopId.success) return response({ error: "Select a Pancake shop." }, 400);
  try {
    return response(await getPancakeWarehouseSettings(shopId.data));
  } catch (error) {
    if (error instanceof PancakeSettingsError) return response({ error: error.message }, error.status);
    return response({ error: "Could not load warehouse settings." }, 503);
  }
}

export async function PUT(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const parsed = pancakeWarehouseInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return response({ error: "Enter valid warehouse mappings." }, 400);
  try {
    return response(await savePancakeWarehouseSettings(parsed.data));
  } catch (error) {
    if (error instanceof PancakeSettingsError) return response({ error: error.message }, error.status);
    return response({ error: "Could not save warehouse settings." }, 503);
  }
}
