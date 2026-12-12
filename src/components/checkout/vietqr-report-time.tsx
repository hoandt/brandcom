"use client";

import { useFormatter, useTranslations } from "next-intl";

export function VietQrReportTime({ reportedAt }: { reportedAt: string }) {
  const t = useTranslations("Account");
  const format = useFormatter();
  const date = format.dateTime(new Date(reportedAt), {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  return (
    <p className="m-0 text-xs leading-snug text-muted-foreground">
      {t.rich("orderVietQrReportTime", {
        timestamp: date,
        time: (chunks) => <time className="font-medium tabular-nums" dateTime={reportedAt}>{chunks}</time>,
      })}
    </p>
  );
}
