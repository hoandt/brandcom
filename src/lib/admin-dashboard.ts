export const DASHBOARD_PERIODS = [
  "today",
  "yesterday",
  "last7Days",
  "last30Days",
  "thisMonth",
] as const;

export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export const CORE_ORDER_STATUSES = [
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
] as const;

export type DashboardStatusRow = {
  status: string;
  count: number;
  revenue: number;
};

export type DashboardPaymentRow = {
  status: string;
  count: number;
  revenue: number;
};

export type DashboardPeriodSummary = {
  ordersCount: number;
  activeOrdersCount: number;
  revenue: number;
  cancelledCount: number;
  cancelledRevenue: number;
};

export type AdminDashboardMetrics = {
  // Lifetime totals (backward-compatible fields)
  revenue: number;
  ordersCount: number;
  // Period-scoped summary
  currency: string;
  timezone: string;
  period: DashboardPeriod;
  range: {
    start: string;
    end: string;
    startDate: string;
    endDate: string;
  };
  summary: DashboardPeriodSummary;
  previousSummary: DashboardPeriodSummary;
  statusBreakdown: DashboardStatusRow[];
  paymentBreakdown: DashboardPaymentRow[];
};

type CalendarDate = { year: number; month: number; day: number };

const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";

export function parseDashboardPeriod(value: string | null | undefined): DashboardPeriod {
  if (value && (DASHBOARD_PERIODS as readonly string[]).includes(value)) {
    return value as DashboardPeriod;
  }
  return "today";
}

function getSafeTimeZone(timeZone?: string | null): string {
  const candidate = timeZone || DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function getLocalDateParts(date: Date, timeZone: string): CalendarDate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  return {
    year: Number(parts.find((p) => p.type === "year")!.value),
    month: Number(parts.find((p) => p.type === "month")!.value),
    day: Number(parts.find((p) => p.type === "day")!.value),
  };
}

function addCalendarDays(date: CalendarDate, deltaDays: number): CalendarDate {
  const utc = new Date(Date.UTC(date.year, date.month - 1, date.day + deltaDays));
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  };
}

function formatIsoCalendarDate(date: CalendarDate): string {
  const y = String(date.year).padStart(4, "0");
  const m = String(date.month).padStart(2, "0");
  const d = String(date.day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(utcMs));

  const year = Number(parts.find((p) => p.type === "year")!.value);
  const month = Number(parts.find((p) => p.type === "month")!.value);
  const day = Number(parts.find((p) => p.type === "day")!.value);
  const hour = Number(parts.find((p) => p.type === "hour")!.value) % 24;
  const minute = Number(parts.find((p) => p.type === "minute")!.value);
  const second = Number(parts.find((p) => p.type === "second")!.value);

  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return localAsUtc - utcMs;
}

export function startOfDayInTimeZone(date: CalendarDate, timeZone: string): Date {
  const guess = Date.UTC(date.year, date.month - 1, date.day, 0, 0, 0);
  const firstOffset = getTimeZoneOffsetMs(guess, timeZone);
  const candidate = guess - firstOffset;
  const refinedOffset = getTimeZoneOffsetMs(candidate, timeZone);
  return new Date(guess - refinedOffset);
}

export function getDashboardPeriodRanges(
  period: DashboardPeriod,
  timeZone?: string | null,
  now = new Date(),
) {
  const tz = getSafeTimeZone(timeZone);
  const today = getLocalDateParts(now, tz);
  const tomorrow = addCalendarDays(today, 1);

  let startCal: CalendarDate;
  let endCalExclusive: CalendarDate;
  let prevStartCal: CalendarDate;
  let prevEndCalExclusive: CalendarDate;

  switch (period) {
    case "today": {
      startCal = today;
      endCalExclusive = tomorrow;
      prevStartCal = addCalendarDays(today, -1);
      prevEndCalExclusive = today;
      break;
    }
    case "yesterday": {
      startCal = addCalendarDays(today, -1);
      endCalExclusive = today;
      prevStartCal = addCalendarDays(today, -2);
      prevEndCalExclusive = startCal;
      break;
    }
    case "last7Days": {
      startCal = addCalendarDays(today, -6);
      endCalExclusive = tomorrow;
      prevStartCal = addCalendarDays(today, -13);
      prevEndCalExclusive = startCal;
      break;
    }
    case "last30Days": {
      startCal = addCalendarDays(today, -29);
      endCalExclusive = tomorrow;
      prevStartCal = addCalendarDays(today, -59);
      prevEndCalExclusive = startCal;
      break;
    }
    case "thisMonth": {
      startCal = { year: today.year, month: today.month, day: 1 };
      endCalExclusive = tomorrow;
      const prevMonthYear = today.month === 1 ? today.year - 1 : today.year;
      const prevMonth = today.month === 1 ? 12 : today.month - 1;
      prevStartCal = { year: prevMonthYear, month: prevMonth, day: 1 };
      prevEndCalExclusive = startCal;
      break;
    }
  }

  const endCalInclusive = addCalendarDays(endCalExclusive, -1);

  return {
    timezone: tz,
    current: {
      start: startOfDayInTimeZone(startCal, tz),
      end: startOfDayInTimeZone(endCalExclusive, tz),
      startDate: formatIsoCalendarDate(startCal),
      endDate: formatIsoCalendarDate(endCalInclusive),
    },
    previous: {
      start: startOfDayInTimeZone(prevStartCal, tz),
      end: startOfDayInTimeZone(prevEndCalExclusive, tz),
    },
  };
}

export type RawStatusGroup = {
  status: string;
  count: number;
  revenue: number;
};

export function summarizeStatusGroups(groups: RawStatusGroup[]): {
  summary: DashboardPeriodSummary;
  statusBreakdown: DashboardStatusRow[];
} {
  const byStatus = new Map<string, DashboardStatusRow>();

  let ordersCount = 0;
  let activeOrdersCount = 0;
  let revenue = 0;
  let cancelledCount = 0;
  let cancelledRevenue = 0;

  for (const group of groups) {
    const existing = byStatus.get(group.status);
    if (existing) {
      existing.count += group.count;
      existing.revenue += group.revenue;
    } else {
      byStatus.set(group.status, {
        status: group.status,
        count: group.count,
        revenue: group.revenue,
      });
    }

    ordersCount += group.count;
    if (group.status === "CANCELLED") {
      cancelledCount += group.count;
      cancelledRevenue += group.revenue;
    } else {
      activeOrdersCount += group.count;
      revenue += group.revenue;
    }
  }

  const orderedStatuses: string[] = [];
  if (byStatus.has("PENDING")) orderedStatuses.push("PENDING");
  orderedStatuses.push("PROCESSING", "SHIPPED", "DELIVERED");
  if (byStatus.has("COMPLETED")) orderedStatuses.push("COMPLETED");
  orderedStatuses.push("CANCELLED");

  for (const status of byStatus.keys()) {
    if (!orderedStatuses.includes(status)) {
      orderedStatuses.push(status);
    }
  }

  const statusBreakdown: DashboardStatusRow[] = orderedStatuses.map((status) => {
    const row = byStatus.get(status);
    return row ?? { status, count: 0, revenue: 0 };
  });

  return {
    summary: {
      ordersCount,
      activeOrdersCount,
      revenue,
      cancelledCount,
      cancelledRevenue,
    },
    statusBreakdown,
  };
}
