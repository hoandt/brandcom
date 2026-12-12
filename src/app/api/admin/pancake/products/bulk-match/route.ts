import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/admin-authorization";
import { getPancakeConfig } from "@/lib/pancake-settings.server";
import type { SkuMatchEvent } from "@/lib/pancake-sku-match";
import { matchPancakeSkus, skuMatchErrorMessage } from "@/lib/pancake-sku-match.server";
import { noStoreHeaders } from "@/lib/storefront-cache";

export const runtime = "nodejs";
export const maxDuration = 120;

const input = z.object({ shopId: z.number().int().positive().max(2147483647) });

export async function POST(request: Request) {
  const denial = await requireAdminApi();
  if (denial) return denial;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Select a Pancake shop." }, { status: 400, headers: noStoreHeaders });

  const config = await getPancakeConfig(parsed.data.shopId).catch(() => null);
  if (!config) return NextResponse.json({ error: "This Pancake shop is not connected." }, { status: 409, headers: noStoreHeaders });

  const stop = new AbortController();
  const signal = AbortSignal.any([request.signal, stop.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      function send(event: SkuMatchEvent) {
        if (!signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      }
      void (async () => {
        try {
          const result = await matchPancakeSkus(config, progress => send({ type: "progress", progress }), signal);
          send({ type: "result", result });
        } catch (error) {
          send({ type: "error", error: skuMatchErrorMessage(error) });
        } finally {
          if (!stop.signal.aborted) controller.close();
        }
      })();
    },
    cancel() {
      stop.abort();
    },
  });

  return new Response(stream, {
    headers: { ...noStoreHeaders, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" },
  });
}
