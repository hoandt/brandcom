import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-authorization";
import {
  getOrderNotificationChannelStatus,
  orderNotificationChannelInput,
  saveOrderNotificationChannel,
} from "@/lib/order-notification-channels";
import { noStoreHeaders } from "@/lib/storefront-cache";

export const runtime = "nodejs";

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStoreHeaders });
}

export async function GET() {
  const denial = await requireAdminApi();
  if (denial) return denial;

  try {
    return NextResponse.json(await getOrderNotificationChannelStatus(), { headers: noStoreHeaders });
  } catch {
    return failure("Could not load notification channels.", 500);
  }
}

export async function PUT(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;

  const body = await request.json().catch(() => null);
  const result = orderNotificationChannelInput.safeParse(body);
  if (!result.success) {
    return failure(body?.provider === "pumble"
      ? "Enter a valid Pumble incoming webhook URL."
      : "Enter a valid Telegram bot token and chat ID.", 400);
  }

  try {
    await saveOrderNotificationChannel(result.data);
    return new NextResponse(null, { status: 204, headers: noStoreHeaders });
  } catch {
    return failure("Could not update the notification channel.", 500);
  }
}
