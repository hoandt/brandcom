import { NextResponse } from "next/server";
import { z } from "zod";
import { checkoutVietQrReferencePattern, getCheckoutVietQrReference } from "@/lib/checkout-vietqr-reference";
import { getStoreSettings } from "@/lib/store-settings";
import { createVietQrPaymentDetails, generateVietQrPng, generateVietQrSvg, getVietQrConfig } from "@/lib/vietqr";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store" };
const amountSchema = z.number().int().positive().max(9_999_999_999_999);
const requestSchema = z.object({ checkoutKey: z.string().regex(/^[a-f0-9]{32}$/), amount: amountSchema });
const failure = (status: number) => NextResponse.json({ error: "VietQR unavailable" }, { status, headers });

// Build payment details from the displayed checkout total. The order endpoint
// calculates the final payable total and retains the same transfer reference.
export async function POST(request: Request) {
  const input = requestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return failure(400);

  const config = getVietQrConfig();
  if (!config.configured || (await getStoreSettings()).currency !== "VND") return failure(503);

  const { checkoutKey, amount } = input.data;
  const transferContent = getCheckoutVietQrReference(checkoutKey);
  const query = new URLSearchParams({ reference: transferContent, amount: String(amount) });
  const details = createVietQrPaymentDetails(
    config.config,
    `/api/checkout/vietqr?${query}`,
    amount,
    transferContent,
  );
  return NextResponse.json(details, { headers });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const reference = params.get("reference") ?? "";
  const amount = amountSchema.safeParse(Number(params.get("amount")));
  if (!checkoutVietQrReferencePattern.test(reference) || !amount.success) return failure(400);

  const config = getVietQrConfig();
  if (!config.configured) return failure(503);

  const svg = params.get("format") === "svg";
  try {
    const generate = svg ? generateVietQrSvg : generateVietQrPng;
    const image = await generate({ config: config.config, orderNumber: reference, amount: amount.data });
    return new Response(new Uint8Array(image), {
      headers: {
        ...headers,
        "Content-Type": svg ? "image/svg+xml" : "image/png",
        "Content-Disposition": `inline; filename="vietqr-${reference}.${svg ? "svg" : "png"}"`,
        "X-Content-Type-Options": "nosniff",
        ...(svg && { "Content-Security-Policy": "default-src 'none'; sandbox" }),
      },
    });
  } catch {
    return failure(500);
  }
}
