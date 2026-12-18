import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-authorization";
import {
  getDashboardPeriodRanges,
  parseDashboardPeriod,
  summarizeStatusGroups,
  type AdminDashboardMetrics,
  type DashboardPaymentRow,
} from "@/lib/admin-dashboard";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/lib/store-settings";

const PAYMENT_STATUS_ORDER = ["PAID", "PENDING", "REFUNDED"] as const;

export async function GET(request: Request) {
  try {
    const denial = await requireAdminApi();
    if (denial) return denial;

    const url = new URL(request.url);
    const period = parseDashboardPeriod(url.searchParams.get("period"));
    const settings = await getStoreSettings();
    const { timezone, current, previous } = getDashboardPeriodRanges(
      period,
      settings.timezone,
    );

    const visibleOrderFilter = { orderStatus: { not: DELETED_ORDER_STATUS } };

    const [
      lifetimeAggregate,
      currentStatusGroups,
      previousStatusGroups,
      currentPaymentGroups,
    ] = await Promise.all([
      prisma.order.aggregate({
        where: visibleOrderFilter,
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
      prisma.order.groupBy({
        by: ["orderStatus"],
        where: {
          ...visibleOrderFilter,
          createdAt: { gte: current.start, lt: current.end },
        },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
      prisma.order.groupBy({
        by: ["orderStatus"],
        where: {
          ...visibleOrderFilter,
          createdAt: { gte: previous.start, lt: previous.end },
        },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
      prisma.order.groupBy({
        by: ["paymentStatus"],
        where: {
          ...visibleOrderFilter,
          createdAt: { gte: current.start, lt: current.end },
        },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
    ]);

    const currentResult = summarizeStatusGroups(
      currentStatusGroups.map((group) => ({
        status: group.orderStatus,
        count: group._count._all,
        revenue: Number(group._sum.totalAmount ?? 0),
      })),
    );

    const previousResult = summarizeStatusGroups(
      previousStatusGroups.map((group) => ({
        status: group.orderStatus,
        count: group._count._all,
        revenue: Number(group._sum.totalAmount ?? 0),
      })),
    );

    const paymentMap = new Map<string, DashboardPaymentRow>();
    for (const group of currentPaymentGroups) {
      paymentMap.set(group.paymentStatus, {
        status: group.paymentStatus,
        count: group._count._all,
        revenue: Number(group._sum.totalAmount ?? 0),
      });
    }

    const paymentBreakdown: DashboardPaymentRow[] = [
      ...PAYMENT_STATUS_ORDER.map(
        (status) => paymentMap.get(status) ?? { status, count: 0, revenue: 0 },
      ),
      ...[...paymentMap.values()].filter(
        (row) => !(PAYMENT_STATUS_ORDER as readonly string[]).includes(row.status),
      ),
    ];

    const payload: AdminDashboardMetrics = {
      revenue: Number(lifetimeAggregate._sum.totalAmount ?? 0),
      ordersCount: lifetimeAggregate._count._all,
      currency: settings.currency || "VND",
      timezone,
      period,
      range: {
        start: current.start.toISOString(),
        end: current.end.toISOString(),
        startDate: current.startDate,
        endDate: current.endDate,
      },
      summary: currentResult.summary,
      previousSummary: previousResult.summary,
      statusBreakdown: currentResult.statusBreakdown,
      paymentBreakdown,
    };

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "private, max-age=15, stale-while-revalidate=60",
      },
    });
  } catch (error) {
    console.error("Error fetching metrics:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
