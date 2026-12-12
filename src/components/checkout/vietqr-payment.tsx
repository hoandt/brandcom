"use client";

import { Check, Clock3, Copy, Download, QrCode, ZoomIn } from "lucide-react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, formatPrice } from "@/lib/utils";
import type { VietQrPaymentDetails } from "@/lib/vietqr";
import vietqrBankDirectory from "@/lib/vietqr-bank-directory.json";
import { VietQrBankPicker } from "./vietqr-bank-picker";
import { VietQrTransferReview } from "./vietqr-transfer-review";
import styles from "./vietqr-payment.module.css";

const paymentWindowSeconds = 15 * 60;

function getBankLogoSrc(bankCode: string | null) {
  const code = bankCode?.trim().toLowerCase();
  if (code === "acb") return "/acb-logo.png";
  return vietqrBankDirectory.find((bank) => bank.code.toLowerCase() === code)?.logo ?? null;
}

function VietQrPaymentTimer({ createdAt }: { createdAt?: string | null }) {
  const t = useTranslations("Account");
  const [now, setNow] = useState(Date.now);
  const deadline = Date.parse(createdAt ?? "") + paymentWindowSeconds * 1000;

  useEffect(() => {
    if (!Number.isFinite(deadline) || deadline <= Date.now()) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) window.clearInterval(interval);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [deadline]);

  if (!Number.isFinite(deadline)) return null;
  const remaining = Math.min(paymentWindowSeconds, Math.max(0, Math.ceil((deadline - now) / 1000)));
  if (!remaining) return null;

  const minutes = String(Math.floor(remaining / 60)).padStart(2, "0");
  const seconds = String(remaining % 60).padStart(2, "0");
  return (
    <span
      role="timer"
      aria-label={t("orderVietQrPaymentTimer")}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-sm bg-muted px-2 py-1 text-xs font-semibold tabular-nums text-muted-foreground"
    >
      <Clock3 className="size-3.5" aria-hidden />
      {minutes}:{seconds}
    </span>
  );
}

function VietQrCopyDetails({ details }: { details: VietQrPaymentDetails }) {
  const t = useTranslations("Account");
  const locale = useLocale();
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [copyError, setCopyError] = useState(false);
  const copyTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fields = [
    { label: t("orderVietQrTransferAmount"), value: String(details.amount), display: formatPrice(details.amount, locale, "VND"), featured: true },
    { label: t("orderVietQrReceivingBank"), value: details.bankName, copyable: false },
    { label: t("orderVietQrAccountName"), value: details.accountName, copyable: false },
    { label: t("orderVietQrAccount"), value: details.accountNumber },
    { label: t("orderVietQrContent"), value: details.transferContent, reference: true },
  ];
  const copyMessage = copyError ? t("orderVietQrCopyError") : copiedField ? t("orderVietQrCopied", { field: copiedField }) : "";

  useEffect(() => () => clearTimeout(copyTimeout.current), []);

  async function copyField(label: string, value: string) {
    clearTimeout(copyTimeout.current);
    try {
      await navigator.clipboard.writeText(value);
      setCopyError(false);
      setCopiedField(label);
      copyTimeout.current = setTimeout(() => setCopiedField(null), 1800);
    } catch {
      setCopiedField(null);
      setCopyError(true);
    }
  }

  return (
    <div className="min-w-0 text-left">
      <dl className="m-0 divide-y divide-border/70 rounded-sm border border-border/80">
        {fields.map(({ label, value, display, featured, reference, copyable = true }) => value && (
          <div
            key={label}
            className={cn(
              "relative grid min-h-11 min-w-0 content-center gap-x-3 px-2.5 py-1.5 sm:grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] sm:items-center sm:px-3",
              copyable && "pr-12 sm:pr-12",
              featured && "bg-muted/45",
            )}
          >
            <dt className="text-xs leading-snug text-muted-foreground">{label}</dt>
            <dd className={cn(
              "m-0 min-w-0 select-text wrap-anywhere text-sm font-medium leading-snug tabular-nums sm:text-right",
              featured && "text-xl font-semibold tracking-tight text-foreground sm:text-2xl",
              reference && "font-mono text-xs text-primary sm:text-sm",
            )}>
              {display ?? value}
              {copyable && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn("absolute top-1/2 right-0 size-11 -translate-y-1/2 rounded-sm text-muted-foreground",
                    copiedField === label && "text-primary")}
                  aria-label={t("orderVietQrCopy", { field: label })}
                  onClick={() => void copyField(label, value)}
                >
                  {copiedField === label ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                </Button>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <p role="status" className={cn("m-0 mt-1 text-xs leading-snug", copyError ? "text-destructive" : "text-primary", !copyMessage && "sr-only")}>
        {copyMessage}
      </p>
    </div>
  );
}

function VietQrSaveButton({ qrPngUrl, className }: { qrPngUrl: string; className?: string }) {
  const t = useTranslations("Account");
  return (
    <a
      href={`${qrPngUrl}&download=1`}
      download
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-11 gap-1.5 rounded-sm px-2.5 text-sm", className)}
    >
      <Download className="size-4" aria-hidden />
      {t("orderVietQrDownload")}
    </a>
  );
}

function VietQrCode({ details, orderNumber }: { details: VietQrPaymentDetails; orderNumber: string }) {
  const t = useTranslations("Account");
  const [qrState, setQrState] = useState<"loading" | "ready" | "error">("loading");
  const [previewFailed, setPreviewFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const separator = details.imageUrl.includes("?") ? "&" : "?";
  const qrUrl = `${details.imageUrl}${separator}format=svg${retry ? `&retry=${retry}` : ""}`;
  const qrPngUrl = `${details.imageUrl}${separator}format=png${retry ? `&retry=${retry}` : ""}`;
  const bankLogoSrc = getBankLogoSrc(details.bankCode);
  const alt = t("orderVietQrAlt", { number: orderNumber });
  const qrError = (
    <div className="grid justify-items-center gap-2 p-2 text-center">
      <p role="alert" className="m-0 text-xs text-muted-foreground">{t("orderVietQrImageError")}</p>
      <Button type="button" variant="outline" size="sm" onClick={() => {
        setQrState("loading");
        setPreviewFailed(false);
        setRetry((attempt) => attempt + 1);
      }}>
        {t("orderRetry")}
      </Button>
    </div>
  );

  return (
    <Dialog>
      <div className={styles.mobileOnly}>
        <div className="flex flex-wrap gap-2">
          <DialogTrigger render={<Button type="button" variant="outline" className="min-h-11 flex-1 rounded-sm" />}>
            <QrCode className="size-4" aria-hidden />
            {t("orderVietQrShowCode")}
          </DialogTrigger>
          <VietQrSaveButton qrPngUrl={qrPngUrl} className="flex-1" />
        </div>
      </div>

      <div className={cn(styles.desktopOnly, "grid min-w-0 justify-items-center gap-2 rounded-sm border border-border/80 bg-white p-2.5")}>
        <Image src="/vietqr-logo.png" alt="VietQR" width={70} height={24} className="h-6 w-auto object-contain" />
        <div className="relative grid aspect-square w-full place-items-center">
          {qrState !== "error" && (
            <DialogTrigger
              render={<button type="button" className="group relative grid size-full place-items-center rounded-sm focus-visible:outline-2 focus-visible:outline-primary" />}
              disabled={qrState === "loading"}
              aria-label={t("orderVietQrZoom")}
            >
              <Image
                src={qrUrl}
                alt={alt}
                width={480}
                height={480}
                className={cn("h-auto w-full", qrState !== "ready" && "invisible")}
                onLoad={() => setQrState("ready")}
                onError={() => setQrState("error")}
                unoptimized
              />
              <ZoomIn className="absolute right-0.5 bottom-0.5 size-6 rounded-sm bg-foreground/80 p-1 text-background opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
            </DialogTrigger>
          )}
          {qrState === "loading" && <Skeleton className="absolute inset-2 rounded-sm" />}
          {qrState === "error" && qrError}
        </div>
        <div className="flex items-center justify-center gap-2.5">
          <Image src="/napas-logo.webp" alt="Napas 247" width={52} height={14} className="h-3.5 w-auto object-contain" />
          {bankLogoSrc && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bankLogoSrc} alt={details.bankName ?? ""} width={64} height={22} className="h-5 w-auto object-contain" />
          )}
        </div>
        <VietQrSaveButton qrPngUrl={qrPngUrl} className="w-full" />
      </div>

      <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-sm sm:max-w-[23rem]">
        <DialogTitle className="m-0 text-sm font-semibold">{t("orderVietQrShowCode")}</DialogTitle>
        {previewFailed ? qrError : (
          <div className="mx-auto w-full max-w-[16rem] bg-white">
            <Image src={qrPngUrl} alt={alt} width={480} height={480} className="h-auto w-full" unoptimized onError={() => setPreviewFailed(true)} />
          </div>
        )}
        <VietQrCopyDetails details={details} />
        <VietQrSaveButton qrPngUrl={qrPngUrl} className="w-full" />
      </DialogContent>
    </Dialog>
  );
}

export function VietQrPayment({ details, orderNumber, className, orderId, orderCreatedAt, transferReportedAt, supportAction }: {
  details: VietQrPaymentDetails | null;
  orderNumber: string;
  className?: string;
  orderId: string;
  orderCreatedAt?: string | null;
  transferReportedAt?: string | null;
  supportAction?: ReactNode;
}) {
  const t = useTranslations("Account");
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className={cn("grid min-w-0 gap-3 rounded-sm border border-border/80 bg-card p-3 sm:p-4", className)}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="m-0 font-sans text-lg font-semibold leading-tight tracking-tight">{t("orderVietQrOrderTitle")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <span role="status" className="inline-flex items-center gap-1.5 rounded-sm bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />
            {t(transferReportedAt ? "orderVietQrReviewPending" : "orderVietQrPending")}
          </span>
          {!transferReportedAt && <VietQrPaymentTimer createdAt={orderCreatedAt} />}
        </div>
      </header>

      {details && !transferReportedAt && (
        <div className={styles.mobileOnly}>
          <VietQrBankPicker orderId={orderId} amount={details.amount} compact />
        </div>
      )}

      <div className={cn("grid items-start gap-3 sm:gap-4", details && styles.paymentBody)}>
        {details && <VietQrCode key={details.imageUrl} details={details} orderNumber={orderNumber} />}
        <div className="grid min-w-0 content-start gap-3">
          {details ? <VietQrCopyDetails details={details} /> : <p role="status" className="m-0 text-sm text-destructive">{t("orderVietQrUnavailable")}</p>}
          <VietQrTransferReview orderId={orderId} reportedAt={transferReportedAt} supportAction={supportAction} />
        </div>
      </div>
    </section>
  );
}

export function VietQrPaymentSkeleton() {
  const t = useTranslations("Account");
  return (
    <section role="status" aria-label={t("orderVietQrLoading")} className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Skeleton className="h-6 w-40 rounded-sm" />
        <Skeleton className="h-6 w-28 rounded-sm" />
      </div>
      <div className={cn("grid items-start gap-3 sm:gap-4", styles.paymentBody)}>
        <Skeleton className={cn("h-11 rounded-sm", styles.mobileOnly)} />
        <Skeleton className={cn("aspect-square rounded-sm", styles.desktopOnly)} />
        <div className="grid gap-3">
          <Skeleton className="h-56 rounded-sm" />
          <Skeleton className="h-11 w-full rounded-sm sm:w-48" />
        </div>
      </div>
    </section>
  );
}
