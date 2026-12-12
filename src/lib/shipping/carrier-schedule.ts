import { z } from "zod";

export const DEFAULT_CARRIER_TIMEZONE = "Asia/Ho_Chi_Minh";

export const CARRIER_SCHEDULE_DAYS = [1, 2, 3, 4, 5, 6, 0] as const;
export type CarrierScheduleDay = (typeof CARRIER_SCHEDULE_DAYS)[number];

const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const carrierOperatingWindowSchema = z
  .object({
    start: z.string().regex(TIME_PATTERN, "Invalid start time (HH:MM)"),
    end: z.string().regex(TIME_PATTERN, "Invalid end time (HH:MM)"),
  })
  .refine((value) => value.start !== value.end, {
    message: "Start and end time must differ",
  });

export const carrierOperatingScheduleSchema = z.object({
  enabled: z.boolean().default(false),
  timezone: z.string().trim().min(1).max(64).default(DEFAULT_CARRIER_TIMEZONE),
  days: z
    .array(z.number().int().min(0).max(6))
    .max(7)
    .transform((days) => Array.from(new Set(days)).sort((a, b) => a - b) as CarrierScheduleDay[]),
  windows: z.array(carrierOperatingWindowSchema).max(4),
});

export type CarrierOperatingWindow = z.infer<typeof carrierOperatingWindowSchema>;
export type CarrierOperatingSchedule = z.infer<typeof carrierOperatingScheduleSchema>;

export const DEFAULT_CARRIER_SCHEDULE: CarrierOperatingSchedule = {
  enabled: false,
  timezone: DEFAULT_CARRIER_TIMEZONE,
  days: [0, 1, 2, 3, 4, 5, 6],
  windows: [{ start: "08:00", end: "20:00" }],
};

export function parseCarrierOperatingSchedule(raw: unknown): CarrierOperatingSchedule | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = carrierOperatingScheduleSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

const WEEKDAY_MAP: Record<string, CarrierScheduleDay> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getZonedDayAndMinutes(date: Date, timeZone: string): { day: CarrierScheduleDay; minutes: number } {
  const safeTimeZone = timeZone || DEFAULT_CARRIER_TIMEZONE;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: safeTimeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: DEFAULT_CARRIER_TIMEZONE,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
  }

  const weekdayStr = parts.find((part) => part.type === "weekday")?.value ?? "Mon";
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0) % 24;
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);

  return {
    day: WEEKDAY_MAP[weekdayStr] ?? 1,
    minutes: hour * 60 + minute,
  };
}

export interface CarrierScheduleStatus {
  isScheduled: boolean;
  isOpen: boolean;
  windowsLabel: string;
  nextOpenTime: string | null;
  nextOpenDay: CarrierScheduleDay | null;
  nextOpenIsToday: boolean;
  nextOpenIsTomorrow: boolean;
}

export function formatOperatingWindows(windows: CarrierOperatingWindow[]): string {
  return windows.map((window) => `${window.start}–${window.end}`).join(", ");
}

export function getCarrierScheduleStatus(
  rawSchedule: CarrierOperatingSchedule | null | undefined,
  now: Date = new Date(),
): CarrierScheduleStatus {
  const schedule = parseCarrierOperatingSchedule(rawSchedule);
  if (!schedule || !schedule.enabled) {
    return {
      isScheduled: false,
      isOpen: true,
      windowsLabel: "",
      nextOpenTime: null,
      nextOpenDay: null,
      nextOpenIsToday: false,
      nextOpenIsTomorrow: false,
    };
  }

  const windowsLabel = formatOperatingWindows(schedule.windows);
  if (schedule.days.length === 0 || schedule.windows.length === 0) {
    return {
      isScheduled: true,
      isOpen: false,
      windowsLabel,
      nextOpenTime: null,
      nextOpenDay: null,
      nextOpenIsToday: false,
      nextOpenIsTomorrow: false,
    };
  }

  const { day, minutes } = getZonedDayAndMinutes(now, schedule.timezone);
  const previousDay = ((day + 6) % 7) as CarrierScheduleDay;
  const daySet = new Set(schedule.days);

  const isOpen = schedule.windows.some((window) => {
    const start = timeToMinutes(window.start);
    const end = window.end === "00:00" ? 24 * 60 : timeToMinutes(window.end);

    if (start < end) {
      return daySet.has(day) && minutes >= start && minutes < end;
    }

    // Overnight window (e.g. 22:00–06:00)
    return (
      (daySet.has(day) && minutes >= start) ||
      (daySet.has(previousDay) && minutes < end)
    );
  });

  if (isOpen) {
    return {
      isScheduled: true,
      isOpen: true,
      windowsLabel,
      nextOpenTime: null,
      nextOpenDay: null,
      nextOpenIsToday: false,
      nextOpenIsTomorrow: false,
    };
  }

  const sortedWindows = [...schedule.windows].sort(
    (a, b) => timeToMinutes(a.start) - timeToMinutes(b.start),
  );

  // Check for another window later today
  if (daySet.has(day)) {
    const laterToday = sortedWindows.find((window) => timeToMinutes(window.start) > minutes);
    if (laterToday) {
      return {
        isScheduled: true,
        isOpen: false,
        windowsLabel,
        nextOpenTime: laterToday.start,
        nextOpenDay: day,
        nextOpenIsToday: true,
        nextOpenIsTomorrow: false,
      };
    }
  }

  // Otherwise check the next 7 days
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidateDay = ((day + offset) % 7) as CarrierScheduleDay;
    if (daySet.has(candidateDay)) {
      return {
        isScheduled: true,
        isOpen: false,
        windowsLabel,
        nextOpenTime: sortedWindows[0]?.start ?? null,
        nextOpenDay: candidateDay,
        nextOpenIsToday: false,
        nextOpenIsTomorrow: offset === 1,
      };
    }
  }

  return {
    isScheduled: true,
    isOpen: false,
    windowsLabel,
    nextOpenTime: null,
    nextOpenDay: null,
    nextOpenIsToday: false,
    nextOpenIsTomorrow: false,
  };
}

export function isCarrierOpenNow(
  rawSchedule: unknown,
  now: Date = new Date(),
): boolean {
  const schedule = parseCarrierOperatingSchedule(rawSchedule);
  return getCarrierScheduleStatus(schedule, now).isOpen;
}
