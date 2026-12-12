import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { requireFinanceApi } from "@/lib/finance-access";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";
import { vietQrLogFilters, type VietQrLogPage } from "@/lib/vietqr-reconciliation";

const pageSize = 30;
const filters = z.object({
  reference: z.string().trim().max(160),
  result: z.enum(vietQrLogFilters),
  cursor: z.string().min(1).max(80).optional(),
});

export async function GET(request: Request) {
  const denial = await requireFinanceApi();
  if (denial) return denial;

  const query = new URL(request.url).searchParams;
  const parsed = filters.safeParse({
    reference: query.get("reference") ?? "",
    result: query.get("result") ?? "all",
    cursor: query.get("cursor") ?? undefined,
  });
  if (!parsed.success) return NextResponse.json({ error: "invalidFilters" }, { status: 400, headers: noStoreHeaders });

  const { reference, result, cursor } = parsed.data;
  const paid = { paymentStatus: "PAID", httpStatus: 200 };
  const resultFilters: Record<typeof result, Prisma.VietQrCallbackLogWhereInput> = {
    all: {}, paid: { ...paid, test: false }, review: { test: false, NOT: paid }, test: { test: true },
  };

  try {
    const rows = await prisma.vietQrCallbackLog.findMany({
      where: {
        ...resultFilters[result],
        ...(reference && { OR: [{ transactionId: reference }, { orderReference: reference }, { orderNumber: reference }, { eventId: reference }] }),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      take: pageSize + 1,
      select: {
        id: true, source: true, payloadHash: true, payload: true, deliveryKey: true,
        transactionId: true, eventId: true, messageId: true, bankCode: true, accountLastFour: true,
        bankReceivedAt: true, orderReference: true, orderId: true, orderNumber: true, amount: true, expectedAmount: true,
        currency: true, paymentStatus: true, outcome: true, httpStatus: true, test: true, createdAt: true,
      },
    });
    const entries = rows.slice(0, pageSize).map(({ amount, expectedAmount, bankReceivedAt, createdAt, ...row }) => ({
      ...row,
      amount: amount?.toString() ?? null,
      expectedAmount: expectedAmount?.toString() ?? null,
      bankReceivedAt: bankReceivedAt?.toISOString() ?? null,
      createdAt: createdAt.toISOString(),
    }));
    return NextResponse.json({ entries, nextCursor: rows.length > pageSize ? entries.at(-1)?.id ?? null : null } satisfies VietQrLogPage,
      { headers: noStoreHeaders });
  } catch {
    return NextResponse.json({ error: "loadFailed" }, { status: 503, headers: noStoreHeaders });
  }
}
