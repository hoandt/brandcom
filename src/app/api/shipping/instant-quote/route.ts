import { NextResponse } from "next/server";
import {
  fetchInstantShippingQuote,
  InstantQuoteError,
  instantQuoteRequestSchema,
} from "@/lib/shipping/instant-quote.server";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const parsed = instantQuoteRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Invalid shipping address" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  try {
    const quote = await fetchInstantShippingQuote(parsed.data);
    return NextResponse.json(quote, {
      status: 200,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof InstantQuoteError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    return NextResponse.json(
      { ok: false, error: "Unable to calculate instant shipping quote" },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
