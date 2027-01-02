import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { POST as placeOrder } from "@/app/api/checkout/route";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { bankCheckoutCookie, bankCheckoutReceiptSchema, checkoutBankSelectionSchema } from "@/lib/vietqr-checkout-navigation";
import { checkoutOrderPath, checkoutReceiptCookie } from "@/lib/checkout-confirmation";
import { getVietQrConfig, isVietQrPaymentMethod } from "@/lib/vietqr";
import { getStoreSettings } from "@/lib/store-settings";

export const runtime = "nodejs";

const checkoutPayload = z.object({
  paymentMethod: z.string().refine(isVietQrPaymentMethod),
  vietQrCheckoutKey: z.string().regex(/^[a-f0-9]{32}$/),
  totalAmount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
}).passthrough();
const orderResult = z.object({
  success: z.literal(true), orderId: bankCheckoutReceiptSchema.shape.orderId, orderNumber: z.string(), resumed: z.boolean().optional(),
});

function redirect(location: string) {
  return new NextResponse(null, { status: 303, headers: { ...noStoreHeaders, Location: location } });
}

function parseField(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value.length > 131_072) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const requestUrl = new URL(request.url);
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  let browserOrigin: URL | null = null;
  try {
    browserOrigin = origin ? new URL(origin) : null;
  } catch {
    // Invalid origins are rejected before placing an order.
  }
  if ((site && site !== "same-origin") || !browserOrigin ||
    !["http:", "https:"].includes(browserOrigin.protocol) ||
    browserOrigin.host !== (request.headers.get("host") ?? requestUrl.host)) {
    return new NextResponse(null, { status: 403, headers: noStoreHeaders });
  }

  const form = await request.formData().catch(() => null);
  const parsedLocale = z.enum(["vi", "en", "th"]).safeParse(form?.get("locale"));
  const locale = parsedLocale.success ? parsedLocale.data : "vi";
  const failure = (code: string) => redirect(`/${locale}/checkout?${new URLSearchParams({ bankCheckoutError: code })}`);
  const input = checkoutPayload.safeParse(parseField(form?.get("checkout") ?? null));
  const bank = checkoutBankSelectionSchema.safeParse(parseField(form?.get("bank") ?? null));
  if (!input.success || !bank.success) return failure("CHECKOUT_FAILED");

  if (!(await auth())?.user?.id) return failure("CHECKOUT_FAILED");
  if (!getVietQrConfig().configured || (await getStoreSettings()).currency !== "VND") return failure("CHECKOUT_FAILED");

  const { vietQrCheckoutKey: checkoutKey } = input.data;
  const saved = await placeOrder(new Request(new URL("/api/checkout", browserOrigin), {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: request.headers.get("cookie") ?? "" },
    body: JSON.stringify({ ...input.data, vietQrReportedAmount: undefined, resumePendingVietQr: undefined }),
  }));
  const order = await saved.json().catch(() => null);
  const parsedOrder = orderResult.safeParse(order);
  if (!saved.ok || !parsedOrder.success) {
    return failure(typeof order?.code === "string" ? order.code : "CHECKOUT_FAILED");
  }

  const { orderId } = parsedOrder.data;
  const response = redirect(checkoutOrderPath(locale, { ...parsedOrder.data, created: saved.status === 201 }, "VNPAY"));
  const receipt = saved.cookies.get(checkoutReceiptCookie(orderId));
  if (receipt) response.cookies.set(receipt);
  response.cookies.set(bankCheckoutCookie, JSON.stringify({ checkoutKey, orderId }), {
    path: `/${locale}/checkout`,
    maxAge: 300,
    sameSite: "lax",
    secure: browserOrigin.protocol === "https:",
  });
  return response;
}
