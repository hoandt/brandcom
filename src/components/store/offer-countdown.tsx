"use client";

import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";

export function OfferCountdown({ endsAt, onExpire }: {
  endsAt: string;
  onExpire: (endsAt: string) => void;
}) {
  const t = useTranslations("ProductOffer");
  const format = useFormatter();
  const [remaining, setRemaining] = useState<number>();

  useEffect(() => {
    const deadline = Date.parse(endsAt);
    if (!Number.isFinite(deadline)) return;

    let timeout: number | undefined;
    function tick() {
      const milliseconds = deadline - Date.now();
      const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
      setRemaining(seconds);
      if (seconds === 0) {
        onExpire(endsAt);
        return;
      }
      timeout = window.setTimeout(tick, milliseconds - (seconds - 1) * 1000);
    }

    tick();
    return () => window.clearTimeout(timeout);
  }, [endsAt, onExpire]);

  if (!remaining) return null;

  const days = Math.floor(remaining / 86400);
  const hours = Math.floor(remaining / 3600) % 24;
  const minutes = Math.floor(remaining / 60) % 60;
  const seconds = remaining % 60;
  const time = [hours, minutes, seconds].map((value) => format.number(value, { minimumIntegerDigits: 2, useGrouping: false })).join(":");
  const spokenTime = [
    days > 0 ? `${days} ${t("countdownUnits.days")}` : undefined,
    `${hours} ${t("countdownUnits.hours")}`,
    `${minutes} ${t("countdownUnits.minutes")}`,
    `${seconds} ${t("countdownUnits.seconds")}`,
  ].filter(Boolean).join(" ");

  return (
    <span
      role="timer"
      aria-live="off"
      className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded-full border border-[#E0A0A0] bg-[#FFF0F5] px-1.5 text-xs leading-none font-semibold whitespace-nowrap text-[#781D32] tabular-nums"
    >
      <span className="sr-only">{t("offerRemaining")} {spokenTime}</span>
      <Timer className="size-3" strokeWidth={1.8} aria-hidden="true" />
      <span aria-hidden="true">{days > 0 ? t("countdownWithDays", { days, time }) : time}</span>
    </span>
  );
}
