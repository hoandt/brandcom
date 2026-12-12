import { NextResponse } from "next/server";
import { z } from "zod";
import type { BankAppReturnLogPage } from "@/lib/bank-app-return-log";
import { requireFinanceApi } from "@/lib/finance-access";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";

const pageSize = 30;
const cursorSchema = z.string().regex(/^[a-z0-9]{1,80}$/i).optional();

export async function GET(request: Request) {
  const denial = await requireFinanceApi();
  if (denial) return denial;

  const parsed = cursorSchema.safeParse(new URL(request.url).searchParams.get("cursor") ?? undefined);
  if (!parsed.success) return NextResponse.json({ error: "invalidCursor" }, { status: 400, headers: noStoreHeaders });

  try {
    const rows = await prisma.bankAppReturnLog.findMany({
      ...(parsed.data && { cursor: { id: parsed.data }, skip: 1 }),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pageSize + 1,
      select: { id: true, createdAt: true, outcome: true, destination: true, orderId: true, orderNumber: true },
    });
    const entries = rows.slice(0, pageSize).map(({ createdAt, ...row }) => ({ ...row, createdAt: createdAt.toISOString() }));
    return NextResponse.json({ entries, nextCursor: rows.length > pageSize ? entries.at(-1)?.id ?? null : null } satisfies BankAppReturnLogPage,
      { headers: noStoreHeaders });
  } catch {
    return NextResponse.json({ error: "loadFailed" }, { status: 503, headers: noStoreHeaders });
  }
}
