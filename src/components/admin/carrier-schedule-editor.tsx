"use client";

import { Clock, Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  CARRIER_SCHEDULE_DAYS,
  DEFAULT_CARRIER_TIMEZONE,
  getCarrierScheduleStatus,
  type CarrierOperatingSchedule,
  type CarrierScheduleDay,
} from "@/lib/shipping/carrier-schedule";
import { cn } from "@/lib/utils";

const ALL_DAYS: CarrierScheduleDay[] = [0, 1, 2, 3, 4, 5, 6];
const MON_SAT_DAYS: CarrierScheduleDay[] = [1, 2, 3, 4, 5, 6];
const WEEKDAYS: CarrierScheduleDay[] = [1, 2, 3, 4, 5];

interface CarrierScheduleEditorProps {
  value: CarrierOperatingSchedule;
  onChange: (next: CarrierOperatingSchedule) => void;
  disabled?: boolean;
}

export function CarrierScheduleEditor({
  value,
  onChange,
  disabled = false,
}: CarrierScheduleEditorProps) {
  const t = useTranslations("AdminCarriers");
  const status = getCarrierScheduleStatus(value);

  const presets: Array<{
    key: "presetBusiness" | "presetDaytime" | "presetExpress";
    days: CarrierScheduleDay[];
    windows: Array<{ start: string; end: string }>;
  }> = [
    {
      key: "presetBusiness",
      days: MON_SAT_DAYS,
      windows: [{ start: "08:00", end: "17:30" }],
    },
    {
      key: "presetDaytime",
      days: ALL_DAYS,
      windows: [{ start: "08:00", end: "20:00" }],
    },
    {
      key: "presetExpress",
      days: ALL_DAYS,
      windows: [{ start: "08:00", end: "21:00" }],
    },
  ];

  const toggleDay = (day: CarrierScheduleDay) => {
    const exists = value.days.includes(day);
    const nextDays = exists
      ? value.days.filter((item) => item !== day)
      : [...value.days, day].sort((a, b) => a - b);
    onChange({ ...value, days: nextDays as CarrierScheduleDay[] });
  };

  const updateWindow = (index: number, field: "start" | "end", time: string) => {
    const nextWindows = value.windows.map((window, idx) =>
      idx === index ? { ...window, [field]: time } : window,
    );
    onChange({ ...value, windows: nextWindows });
  };

  const addWindow = () => {
    if (value.windows.length >= 4) return;
    onChange({
      ...value,
      windows: [...value.windows, { start: "13:30", end: "18:00" }],
    });
  };

  const removeWindow = (index: number) => {
    if (value.windows.length <= 1) return;
    onChange({
      ...value,
      windows: value.windows.filter((_, idx) => idx !== index),
    });
  };

  const applyPreset = (
    days: CarrierScheduleDay[],
    windows: Array<{ start: string; end: string }>,
  ) => {
    onChange({
      enabled: true,
      timezone: value.timezone || DEFAULT_CARRIER_TIMEZONE,
      days,
      windows,
    });
  };

  const hasInvalidWindow =
    value.enabled && value.windows.some((window) => !window.start || !window.end || window.start === window.end);
  const hasNoDays = value.enabled && value.days.length === 0;

  return (
    <div className="space-y-3 rounded-xl border border-border/75 bg-muted/25 p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Clock className="size-3.5 text-primary" aria-hidden="true" />
            <span className="text-sm font-semibold text-foreground">{t("scheduleTitle")}</span>
            {!value.enabled && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {t("scheduleAlways")}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("scheduleSubtitle")}</p>
        </div>
        <Switch
          checked={value.enabled}
          disabled={disabled}
          onCheckedChange={(checked) =>
            onChange({
              ...value,
              enabled: checked,
              timezone: value.timezone || DEFAULT_CARRIER_TIMEZONE,
              days: value.days.length ? value.days : ALL_DAYS,
              windows: value.windows.length ? value.windows : [{ start: "08:00", end: "20:00" }],
            })
          }
          aria-label={t("scheduleTitle")}
        />
      </div>

      {value.enabled && (
        <div className="space-y-3 border-t border-border/60 pt-3">
          {/* Live status preview */}
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
              status.isOpen
                ? "border-primary/25 bg-primary/[0.06] text-primary"
                : "border-border bg-card text-muted-foreground",
            )}
          >
            <span className="font-semibold">
              {status.isOpen
                ? t("scheduleStatusOpen")
                : status.nextOpenTime
                  ? status.nextOpenIsToday
                    ? t("scheduleStatusClosedToday", { time: status.nextOpenTime })
                    : status.nextOpenIsTomorrow
                      ? t("scheduleStatusClosedTomorrow", { time: status.nextOpenTime })
                      : t("scheduleStatusClosedDay", {
                          day: t(`dayShort.${status.nextOpenDay ?? 1}`),
                          time: status.nextOpenTime,
                        })
                  : t("scheduleStatusClosed")}
            </span>
            <span className="text-[11px] opacity-80">{t("scheduleTimezone")}</span>
          </div>

          {/* One-click presets */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("schedulePresets")}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => applyPreset(preset.days, preset.windows)}
                  className="rounded-full border border-border/80 bg-white px-2.5 py-1 text-xs font-medium text-foreground/85 transition-colors hover:border-primary/40 hover:bg-primary/[0.05] hover:text-primary disabled:opacity-50"
                >
                  {t(preset.key)}
                </button>
              ))}
            </div>
          </div>

          {/* Operating days */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("scheduleDays")}
              </span>
              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange({ ...value, days: ALL_DAYS })}
                  className="text-muted-foreground underline-offset-2 hover:text-primary hover:underline"
                >
                  {t("scheduleEveryDay")}
                </button>
                <span className="text-border">·</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange({ ...value, days: MON_SAT_DAYS })}
                  className="text-muted-foreground underline-offset-2 hover:text-primary hover:underline"
                >
                  {t("scheduleMonSat")}
                </button>
                <span className="text-border">·</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange({ ...value, days: WEEKDAYS })}
                  className="text-muted-foreground underline-offset-2 hover:text-primary hover:underline"
                >
                  {t("scheduleWeekdays")}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {CARRIER_SCHEDULE_DAYS.map((day) => {
                const selected = value.days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={() => toggleDay(day)}
                    className={cn(
                      "h-9 rounded-lg border text-xs font-semibold transition-colors",
                      selected
                        ? "border-primary/40 bg-primary text-primary-foreground"
                        : "border-border/80 bg-white text-muted-foreground hover:border-primary/30 hover:text-foreground",
                    )}
                  >
                    {t(`dayShort.${day}`)}
                  </button>
                );
              })}
            </div>
            {hasNoDays && (
              <p className="text-xs text-destructive">{t("scheduleNoDaysWarning")}</p>
            )}
          </div>

          {/* Operating time slots */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("scheduleHours")}
              </span>
              {value.windows.length < 4 && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={addWindow}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t("scheduleAddSlot")}
                </button>
              )}
            </div>

            <div className="space-y-2">
              {value.windows.map((window, index) => (
                <div key={index} className="flex items-center gap-2">
                  <input
                    type="time"
                    value={window.start}
                    disabled={disabled}
                    aria-label={t("scheduleFrom")}
                    onChange={(event) => updateWindow(index, "start", event.target.value)}
                    className="h-9 flex-1 rounded-lg border border-input bg-white px-2.5 text-sm tabular-nums outline-none focus-visible:border-primary/50 focus-visible:ring-3 focus-visible:ring-primary/15"
                  />
                  <span className="text-xs font-medium text-muted-foreground">–</span>
                  <input
                    type="time"
                    value={window.end}
                    disabled={disabled}
                    aria-label={t("scheduleTo")}
                    onChange={(event) => updateWindow(index, "end", event.target.value)}
                    className="h-9 flex-1 rounded-lg border border-input bg-white px-2.5 text-sm tabular-nums outline-none focus-visible:border-primary/50 focus-visible:ring-3 focus-visible:ring-primary/15"
                  />
                  {value.windows.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={disabled}
                      onClick={() => removeWindow(index)}
                      aria-label={t("scheduleRemoveSlot")}
                      className="size-8 shrink-0 rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {hasInvalidWindow && (
              <p className="text-xs text-destructive">{t("scheduleInvalidWindow")}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
