import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-authorization";
import { changePancakeIntegration, getPancakeIntegrationSummary, pancakeSettingsAction, PancakeSettingsError } from "@/lib/pancake-settings.server";
import { noStoreHeaders } from "@/lib/storefront-cache";

function response(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: noStoreHeaders });
}

export async function GET() {
  const denial = await requireAdminApi();
  if (denial) return denial;
  try {
    return response(await getPancakeIntegrationSummary());
  } catch {
    return response({ error: "Could not load integrations." }, 503);
  }
}

export async function POST(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const action = pancakeSettingsAction.safeParse(await request.json().catch(() => null));
  if (!action.success) return response({ error: "Enter a valid Pancake shop ID and API token." }, 400);
  try {
    return response(await changePancakeIntegration(action.data));
  } catch (error) {
    if (error instanceof PancakeSettingsError) return response({ error: error.message }, error.status);
    return response({ error: "Could not update the Pancake integration." }, 503);
  }
}
