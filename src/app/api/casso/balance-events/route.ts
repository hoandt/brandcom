import { NextResponse } from "next/server";
import { z } from "zod";
import { balanceHookAccountNumber, readBalanceHookDirectory } from "@/lib/casso-balance-hook-config";
import { authenticateOpenApi } from "@/lib/openapi-auth";
import { prisma } from "@/lib/prisma";
import { noStoreHeaders } from "@/lib/storefront-cache";

const date = z.union([z.string().date(), z.string().datetime({ offset: true })])
  .refine((value) => Number.isFinite(Date.parse(value)));
const query = z.object({
  accountNumber: z.string().regex(balanceHookAccountNumber).optional(),
  from: date.optional(),
  to: date.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().nonnegative().max(2_147_483_647).default(0),
});

function queryDate(value: string | undefined, endOfDay: boolean) {
  return value === undefined ? undefined :
    new Date(value.length === 10 ? `${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}+07:00` : value);
}

const statusLabels = {
  PENDING: "Đang chờ",
  ACTIVE: "Hoạt động",
  ERROR: "Lỗi",
  PAUSED: "Tạm dừng",
  REMOVED: "Đã gỡ",
  REJECTED: "Bị từ chối",
};

export async function GET(request: Request) {
  const auth = authenticateOpenApi(request);
  const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers: noStoreHeaders });
  if (!auth.ok) return respond({ error: auth.message }, auth.status);

  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return respond({ error: "Số tài khoản, thời gian hoặc phân trang không hợp lệ" }, 400);
  const { accountNumber, limit, offset } = parsed.data;
  const from = queryDate(parsed.data.from, false);
  const to = queryDate(parsed.data.to, true);
  if (from && to && from > to) return respond({ error: "Ngày bắt đầu phải trước hoặc bằng ngày kết thúc" }, 400);
  const directory = readBalanceHookDirectory();
  const accountIds = directory.connections.map(({ accountId }) => accountId);

  try {
    const [events, connections] = await prisma.$transaction([
      prisma.cassoBalanceEvent.findMany({
        where: {
          accountId: { in: accountIds },
          accountNumber,
          transactionDatetime: { gte: from, lte: to },
        },
        orderBy: [{ transactionDatetime: "desc" }, { id: "desc" }],
        take: limit + 1,
        skip: offset,
        select: {
          id: true, accountId: true, grantId: true, transactionId: true, accountNumber: true,
          amount: true, currency: true, description: true, runningBalance: true,
          transactionDatetime: true, receivedAt: true, environment: true, bankName: true,
        },
      }),
      prisma.cassoBalanceConnection.findMany({
        where: { accountId: { in: accountIds } },
        orderBy: { accountId: "asc" },
        select: {
          accountId: true, grantId: true, status: true, errorMessage: true, updatedAt: true,
          accounts: {
            where: { accountNumber },
            orderBy: { accountNumber: "asc" },
            select: { accountNumber: true, balance: true, balanceAt: true },
          },
        },
      }),
    ]);
    return respond({
      events: events.slice(0, limit),
      connections: connections.map((connection) => ({ ...connection, statusLabel: statusLabels[connection.status] })),
      configurationError: directory.configurationError,
      nextOffset: events.length > limit ? offset + limit : null,
    });
  } catch {
    console.error("[CASSO_BALANCE_HOOK] Không đọc được biến động đã lưu");
    return respond({ error: "Không đọc được biến động số dư" }, 503);
  }
}
