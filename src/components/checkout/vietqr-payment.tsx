"use client";

import { Check, Clock3, Copy, Download, QrCode, ShieldCheck, ZoomIn } from "lucide-react";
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
import { VietQrReviewCountdown, VietQrTransferReview } from "./vietqr-transfer-review";
import styles from "./vietqr-payment.module.css";

const action = "min-h-11 gap-2 rounded-full px-4 text-sm tracking-normal";
const heading = "m-0 font-sans text-lg font-semibold leading-tight tracking-tight text-foreground";
const paymentCard = "rounded-2xl border border-border/80 bg-card p-4 sm:p-5";
const paymentGrid = cn("grid items-start gap-4 sm:gap-5", styles.paymentBody);
const qrWidth = "mx-auto w-full max-w-[16.5rem]";
const vietQrLogoUrl = "https://auria.fit/vietqr-logo.png";

const PAYMENT_WINDOW_SECONDS = 15 * 60;

function getBankLogoSrc(bankCode: string | null): string | null {
  if (!bankCode) return null;
  const normalized = bankCode.trim().toLowerCase();
  if (normalized === "acb") return "/acb-logo.png";
  const match = vietqrBankDirectory.find((bank) => bank.code.toLowerCase() === normalized);
  return match?.logo ?? null;
}

function usePaymentCountdown(orderId?: string, orderCreatedAt?: string | null, transferReportedAt?: string | null) {
  const [now, setNow] = useState(Date.now);
  const createdTimestamp = orderCreatedAt ? Date.parse(orderCreatedAt) : Number.NaN;
  const paymentDeadline =
    orderId && !transferReportedAt && Number.isFinite(createdTimestamp)
      ? createdTimestamp + PAYMENT_WINDOW_SECONDS * 1000
      : null;
  const paymentRemaining =
    paymentDeadline === null
      ? null
      : Math.min(PAYMENT_WINDOW_SECONDS, Math.max(0, Math.ceil((paymentDeadline - now) / 1000)));
  const paymentExpired = paymentRemaining === 0;

  useEffect(() => {
    if (paymentDeadline === null) return;
    const updateClock = () => {
      const current = Date.now();
      setNow(current);
      if (current >= paymentDeadline) window.clearInterval(timer);
    };
    const timer = window.setInterval(updateClock, 250);
    updateClock();
    return () => window.clearInterval(timer);
  }, [paymentDeadline]);

  return { paymentRemaining, paymentExpired };
}

export function VietQrHeaderTimer({
  orderId,
  orderCreatedAt,
  transferReportedAt,
}: {
  orderId?: string;
  orderCreatedAt?: string | null;
  transferReportedAt?: string | null;
}) {
  const t = useTranslations("Account");
  const { paymentRemaining, paymentExpired } = usePaymentCountdown(orderId, orderCreatedAt, transferReportedAt);

  if (paymentRemaining === null) return null;

  if (paymentExpired) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
        <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{t("orderVietQrPaymentExpired")}</span>
      </span>
    );
  }

  return (
    <div
      role="timer"
      aria-live="off"
      aria-label={t("orderVietQrPaymentTimer")}
      className="inline-flex items-center gap-2 text-xs"
    >
      <span className="hidden text-muted-foreground sm:inline">{t("orderVietQrPaymentTimer")}</span>
      <span className="inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums">
        <span className="grid h-6 min-w-6 place-items-center rounded-sm bg-primary px-1 text-primary-foreground">
          {String(Math.floor(paymentRemaining / 60)).padStart(2, "0")}
        </span>
        <span aria-hidden="true" className="text-primary">:</span>
        <span className="grid h-6 min-w-6 place-items-center rounded-sm bg-primary px-1 text-primary-foreground">
          {String(paymentRemaining % 60).padStart(2, "0")}
        </span>
      </span>
    </div>
  );
}

function VietQrCopyDetails({ details, className }: { details: VietQrPaymentDetails; className?: string }) {
  const t = useTranslations("Account");
  const locale = useLocale();
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [copyError, setCopyError] = useState(false);
  const copyTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fields = [
    { label: t("orderVietQrReceivingBank"), value: details.bankName, copyable: false },
    { label: t("orderVietQrAccount"), value: details.accountNumber },
    { label: t("orderVietQrTransferAmount"), value: String(details.amount), display: formatPrice(details.amount, locale, "VND") },
    { label: t("orderVietQrTxnReference"), value: details.transferContent },
  ];
  const copyMessage = copyError ? t("orderVietQrCopyError") : copiedField ? t("orderVietQrCopied", { field: copiedField }) : "";

  useEffect(() => () => clearTimeout(copyTimeout.current), []);

  async function copyField(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      clearTimeout(copyTimeout.current);
      setCopyError(false);
      setCopiedField(label);
      copyTimeout.current = setTimeout(() => setCopiedField(null), 1800);
    } catch {
      clearTimeout(copyTimeout.current);
      setCopiedField(null);
      setCopyError(true);
    }
  }

  return (
    <div className={cn("w-full text-left", className)}>
      <dl className="m-0 divide-y divide-border/60 rounded-sm bg-muted/60 px-2">
        {fields.map(({ label, value, display, copyable = true }) => value && (
          <div key={label} className={cn("relative grid min-w-0 content-center py-1", copyable ? "min-h-11 pr-11" : "min-h-8")}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="m-0 text-sm font-semibold leading-tight tabular-nums">
              <span className="select-text wrap-anywhere">{display ?? value}</span>
              {copyable && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "absolute top-1/2 right-0 size-11 -translate-y-1/2 rounded-sm",
                    copiedField === label ? "bg-primary/10 text-primary" : "text-muted-foreground",
                  )}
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
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-11 gap-2 rounded-sm px-3 text-sm font-medium tracking-normal", className)}
    >
      <Download className="size-4" aria-hidden />
      {t("orderVietQrDownload")}
    </a>
  );
}

export function VietQrCodeCard({
  details,
  orderNumber,
  orderId,
  className,
}: {
  details: VietQrPaymentDetails | null;
  orderNumber: string;
  orderId?: string;
  className?: string;
}) {
  const t = useTranslations("Account");
  const [qrState, setQrState] = useState<"loading" | "ready" | "error">("loading");
  const [qrPreviewFailed, setQrPreviewFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [qrOpen, setQrOpen] = useState(false);

  if (!details) {
    return (
      <div className={cn("rounded-sm border border-border/80 bg-card p-4 text-center", className)}>
        <p role="status" className="m-0 text-sm text-destructive">{t("orderVietQrUnavailable")}</p>
      </div>
    );
  }

  const separator = details.imageUrl.includes("?") ? "&" : "?";
  const qrRetry = attempt ? `&retry=${attempt}` : "";
  const qrUrl = `${details.imageUrl}${separator}format=svg${qrRetry}`;
  const qrPngUrl = `${details.imageUrl}${separator}format=png${qrRetry}`;
  const bankLogoSrc = getBankLogoSrc(details.bankCode);

  function retryQr() {
    setQrState("loading");
    setQrPreviewFailed(false);
    setAttempt((current) => current + 1);
  }

  const qrError = (
    <div className="flex flex-wrap items-center justify-center gap-2 px-2">
      <p role="alert" className="m-0 text-xs text-muted-foreground">{t("orderVietQrImageError")}</p>
      <Button type="button" variant="outline" className={action} onClick={retryQr}>{t("orderRetry")}</Button>
    </div>
  );

  return (
    <Dialog open={qrOpen} onOpenChange={setQrOpen}>
      <div
        className={cn(
          "mx-auto w-full max-w-[17rem] rounded-sm border border-border/80 bg-white px-3 pt-2.5 pb-3 sm:max-w-[18.5rem] sm:px-4 sm:pt-3.5 sm:pb-4",
          className,
        )}
      >
        <div className="flex justify-center pb-2 sm:pb-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={vietQrLogoUrl}
            alt="VietQR"
            width={84}
            height={28}
            className="h-5.5 w-auto object-contain sm:h-6"
          />
        </div>

        <div className="relative mx-auto grid aspect-square w-full max-w-[13.5rem] place-items-center overflow-hidden rounded-lg border-[1.5px] border-[#1d3566]/80 bg-white p-1.5 sm:max-w-[15.5rem]">
          {qrState !== "error" && (
            <DialogTrigger
              render={<button type="button" className="group relative flex size-full items-center justify-center rounded-sm" />}
              disabled={qrState === "loading"}
              aria-label={t("orderVietQrZoom")}
            >
              <Image
                src={qrUrl}
                alt={t("orderVietQrAlt", { number: orderNumber })}
                width={480}
                height={480}
                className={cn("h-auto w-full motion-safe:transition-transform group-hover:scale-[1.03]", qrState !== "ready" && "invisible")}
                loading="lazy"
                onLoad={() => setQrState("ready")}
                onError={() => setQrState("error")}
                unoptimized
              />
              <ZoomIn
                className="absolute right-1 bottom-1 size-6 rounded-sm bg-neutral-900/90 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                aria-hidden
              />
            </DialogTrigger>
          )}
          {qrState === "loading" && (
            <div role="status" aria-label={t("orderVietQrLoading")} className="absolute inset-2 rounded-sm bg-neutral-100 motion-safe:animate-pulse" />
          )}
          {qrState === "error" && qrError}
        </div>

        <div className="mt-2.5 flex items-center justify-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/napas-logo.webp"
            alt="Napas 247"
            width={52}
            height={14}
            className="h-3.5 w-auto object-contain"
          />
          {(bankLogoSrc || details.bankName) && (
            <>
              <span className="h-4 w-px bg-[#1d3566]/35" aria-hidden />
              {bankLogoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={bankLogoSrc}
                  alt={details.bankName ?? "Bank"}
                  width={64}
                  height={22}
                  className="h-5.5 w-auto object-contain"
                />
              ) : (
                <span className="text-[11px] font-bold text-[#1d3566]">{details.bankName}</span>
              )}
            </>
          )}
        </div>

        <p className="m-0 mt-2 text-center text-xs font-bold uppercase tracking-tight text-foreground select-text">
          {details.accountName}
        </p>
        <VietQrCopyDetails details={details} className="mt-2" />
        {orderId && qrState !== "error" && <VietQrSaveButton qrPngUrl={qrPngUrl} className="mt-2 w-full" />}
      </div>

      <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-sm sm:max-w-[23rem]">
        <DialogTitle className="sr-only">{t("orderVietQrPaymentDetails")}</DialogTitle>
        <div className="flex flex-col items-center px-2 pt-2 pb-1 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={vietQrLogoUrl}
            alt="VietQR"
            width={104}
            height={36}
            className="h-8 w-auto object-contain"
          />
          {qrPreviewFailed ? (
            <div className="mt-3">{qrError}</div>
          ) : (
            <div className="mt-3 w-full max-w-[17rem] overflow-hidden rounded-lg border-[1.5px] border-[#1d3566]/85 bg-white p-2">
              <Image
                src={qrPngUrl}
                alt={t("orderVietQrAlt", { number: orderNumber })}
                width={480}
                height={480}
                unoptimized
                className="mx-auto h-auto w-full"
                onError={() => setQrPreviewFailed(true)}
              />
            </div>
          )}
          <div className="mt-3.5 flex items-center justify-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/napas-logo.webp"
              alt="Napas 247"
              width={64}
              height={17}
              className="h-4 w-auto object-contain"
            />
            {(bankLogoSrc || details.bankName) && (
              <>
                <span className="h-5 w-px bg-[#1d3566]/35" aria-hidden />
                {bankLogoSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={bankLogoSrc}
                    alt={details.bankName ?? "Bank"}
                    width={76}
                    height={28}
                    className="h-7 w-auto object-contain"
                  />
                ) : (
                  <span className="text-xs font-bold text-[#1d3566]">{details.bankName}</span>
                )}
              </>
            )}
          </div>
          <p className="m-0 mt-2 text-xs font-bold uppercase tracking-tight text-foreground select-text">
            {details.accountName}
          </p>
          <VietQrCopyDetails details={details} className="mt-2" />
          {orderId && !qrPreviewFailed && <VietQrSaveButton qrPngUrl={qrPngUrl} className="mt-2 w-full" />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function VietQrCodeCardSkeleton({ className }: { className?: string }) {
  const t = useTranslations("Account");

  return (
    <div
      role="status"
      aria-label={t("orderVietQrLoading")}
      className={cn("mx-auto grid w-full max-w-[18.5rem] justify-items-center gap-2.5 rounded-sm border border-border/80 bg-white px-4 pt-3.5 pb-4", className)}
    >
      <Skeleton className="h-6 w-20 motion-reduce:animate-none" />
      <Skeleton className="aspect-square w-full max-w-[15.5rem] rounded-sm motion-reduce:animate-none" />
      <div className="flex items-center gap-3">
        <Skeleton className="h-4 w-14 motion-reduce:animate-none" />
        <Skeleton className="h-5 w-14 motion-reduce:animate-none" />
      </div>
      <Skeleton className="h-3.5 w-44 motion-reduce:animate-none" />
      <div className="grid w-full gap-1.5">
        <Skeleton className="h-8 rounded-sm motion-reduce:animate-none" />
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-10 rounded-sm motion-reduce:animate-none" />
        ))}
        <Skeleton className="h-11 rounded-sm motion-reduce:animate-none" />
      </div>
    </div>
  );
}

export function VietQrActionPanel({
  details,
  orderId,
  orderCreatedAt,
  transferReportedAt,
  supportAction,
}: {
  details: VietQrPaymentDetails | null;
  orderId: string;
  orderCreatedAt?: string | null;
  transferReportedAt?: string | null;
  supportAction?: ReactNode;
}) {
  const t = useTranslations("Account");
  const locale = useLocale();
  const titleId = useId();
  const { paymentRemaining, paymentExpired } = usePaymentCountdown(orderId, orderCreatedAt, transferReportedAt);

  if (!details) {
    return (
      <section aria-labelledby={titleId} className="grid gap-3">
        <h2 id={titleId} className={heading}>{t("orderVietQrOrderTitle")}</h2>
        <p role="status" className="m-0 text-sm text-destructive">{t("orderVietQrUnavailable")}</p>
        {supportAction && <div className="pt-1">{supportAction}</div>}
      </section>
    );
  }

  const amountLabel = t("orderVietQrTransferAmount");
  const formattedAmount = formatPrice(details.amount, locale, "VND");

  return (
    <section aria-labelledby={titleId} className="min-w-0">
      <h2 id={titleId} className="sr-only">{t("orderVietQrOrderTitle")}</h2>

      <ol className="m-0 list-none p-0">
        {/* Step 1: Transfer amount & scan instruction */}
        <li className="relative pb-4 pl-7 sm:pb-6 sm:pl-8">
          <span
            aria-hidden="true"
            className="absolute top-0 left-0 grid size-5 place-items-center rounded-sm bg-primary text-[11px] font-bold tabular-nums text-primary-foreground sm:size-5.5 sm:text-xs"
          >
            1
          </span>
          <span aria-hidden="true" className="absolute top-5.5 bottom-0 left-[9.5px] w-px bg-border sm:top-6 sm:left-[10.5px]" />

          <div className="grid gap-1.5 sm:gap-2">
            <p className="m-0 text-sm font-semibold leading-snug text-foreground">
              {t("orderVietQrOrderTitle")}
            </p>

            <div className="grid gap-0.5 sm:gap-1">
              <p className="m-0 text-xs text-muted-foreground">{amountLabel}</p>
              <p className="m-0 text-2xl font-bold leading-none tracking-tight tabular-nums text-primary select-text sm:text-[2.125rem]">
                {formattedAmount}
              </p>
            </div>

            <div className="grid gap-1 text-xs leading-relaxed text-muted-foreground">
              <p className="m-0 hidden items-center gap-1.5 text-foreground/80 lg:flex">
                <QrCode className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>{t("orderVietQrScanRightHint")}</span>
              </p>
              <p className="m-0 flex items-center gap-1.5 text-foreground/80 lg:hidden">
                <QrCode className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>{t("orderVietQrScanAboveHint")}</span>
              </p>
              {paymentRemaining !== null && (
                <p className="m-0">
                  {t(paymentExpired ? "orderVietQrPaymentExpiredNotice" : "orderVietQrPaymentTimerNotice")}
                </p>
              )}
            </div>
          </div>
        </li>

        {/* Step 2: Confirm transfer */}
        <li className="relative pl-7 sm:pl-8">
          <span
            aria-hidden="true"
            className="absolute top-0 left-0 grid size-5 place-items-center rounded-sm bg-muted text-[11px] font-bold tabular-nums text-foreground sm:size-5.5 sm:text-xs"
          >
            2
          </span>

          <div className="grid gap-2.5 sm:gap-3">
            <p className="m-0 text-sm font-semibold leading-snug text-foreground">
              {t("orderVietQrReviewStep")}
            </p>

            {transferReportedAt && <VietQrReviewCountdown reportedAt={transferReportedAt} />}

            <VietQrTransferReview orderId={orderId} reportedAt={transferReportedAt ?? null} prominent />

            {supportAction && (
              <div className="pt-0.5">
                {supportAction}
              </div>
            )}
          </div>
        </li>
      </ol>

    </section>
  );
}

export function VietQrActionPanelSkeleton() {
  const t = useTranslations("Account");

  return (
    <div role="status" aria-label={t("orderVietQrLoading")} className="grid gap-6">
      <div className="grid gap-2 pl-8">
        <Skeleton className="h-4 w-40 motion-reduce:animate-none" />
        <Skeleton className="h-3 w-28 motion-reduce:animate-none" />
        <Skeleton className="h-10 w-44 motion-reduce:animate-none" />
        <Skeleton className="h-3.5 w-64 max-w-full motion-reduce:animate-none" />
      </div>
      <div className="grid gap-3 pl-8">
        <Skeleton className="h-4 w-44 motion-reduce:animate-none" />
        <div className="flex flex-wrap gap-2.5">
          <Skeleton className="h-11 w-64 max-w-full rounded-sm motion-reduce:animate-none" />
          <Skeleton className="h-11 w-36 rounded-sm motion-reduce:animate-none" />
        </div>
        <Skeleton className="h-4 w-48 motion-reduce:animate-none" />
      </div>
    </div>
  );
}

type PaymentContentProps = {
  details: VietQrPaymentDetails;
  orderNumber: string;
  titleId: string;
  orderId?: string;
  orderCreatedAt?: string | null;
  transferReportedAt?: string | null;
  compactMobile?: boolean;
  supportAction?: ReactNode;
};

export function VietQrPayment({ details, orderNumber, className, orderId, orderCreatedAt, transferReportedAt, compactMobile, supportAction }: {
  details: VietQrPaymentDetails | null;
  orderNumber: string;
  className?: string;
  orderId?: string;
  orderCreatedAt?: string | null;
  transferReportedAt?: string | null;
  compactMobile?: boolean;
  supportAction?: ReactNode;
}) {
  const t = useTranslations("Account");
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className={cn(paymentCard, className)}>
      {details ? (
        <PaymentContent key={details.imageUrl} details={details} orderNumber={orderNumber} titleId={titleId}
          orderId={orderId} orderCreatedAt={orderCreatedAt} transferReportedAt={transferReportedAt}
          compactMobile={compactMobile} supportAction={supportAction} />
      ) : (
        <>
          <h2 id={titleId} className={heading}>{t("orderVietQrTitle")}</h2>
          <p role="status" className="mt-1 text-sm text-destructive">{t("orderVietQrUnavailable")}</p>
          {supportAction && <div className="mt-2">{supportAction}</div>}
        </>
      )}
    </section>
  );
}

export function VietQrPaymentSkeleton({ className, compactMobile }: { className?: string; compactMobile?: boolean }) {
  const t = useTranslations("Account");

  return (
    <div role="status" aria-label={t("orderVietQrLoading")} className={cn(paymentCard, className)}>
      {compactMobile && (
        <div aria-hidden className={styles.mobileOnly}>
          <div className="grid gap-3">
            <div className="grid grid-cols-4 gap-1.5">
              {Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-16 rounded-sm motion-reduce:animate-none" />)}
            </div>
            <Skeleton className="h-12 rounded-xl motion-reduce:animate-none" />
            <Skeleton className="h-44 rounded-xl motion-reduce:animate-none" />
            <Skeleton className="h-11 rounded-xl motion-reduce:animate-none" />
            <Skeleton className="h-11 rounded-xl motion-reduce:animate-none" />
          </div>
        </div>
      )}
      <div aria-hidden className={cn(paymentGrid, compactMobile && styles.desktopOnly)}>
        <div className="grid gap-2.5">
          <Skeleton className="h-5 w-40 max-w-full motion-reduce:animate-none" />
          <div className={styles.desktopOnly}>
            <Skeleton className="mb-3 h-3 w-44 max-w-full motion-reduce:animate-none" />
            <Skeleton className={cn(qrWidth, "aspect-square rounded-[0.85rem] motion-reduce:animate-none")} />
          </div>
        </div>
        <div className="grid gap-2.5">
          <Skeleton className="h-10 w-32 motion-reduce:animate-none" />
          <Skeleton className="h-4 w-36 motion-reduce:animate-none" />
          <Skeleton className="h-32 rounded-[0.8rem] motion-reduce:animate-none" />
          <Skeleton className="h-3 w-44 max-w-full motion-reduce:animate-none" />
          <Skeleton className={cn("h-11 rounded-[12px] motion-reduce:animate-none", styles.mobileOnly)} />
        </div>
      </div>
    </div>
  );
}

function PaymentContent({ details, orderNumber, titleId, orderId, orderCreatedAt, transferReportedAt, compactMobile, supportAction }: PaymentContentProps) {
  const t = useTranslations("Account");
  const locale = useLocale();
  const [qrState, setQrState] = useState<"loading" | "ready" | "error">("loading");
  const [qrPreviewFailed, setQrPreviewFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [copyError, setCopyError] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [now, setNow] = useState(Date.now);
  const copyTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const separator = details.imageUrl.includes("?") ? "&" : "?";
  const qrRetry = attempt ? `&retry=${attempt}` : "";
  const qrUrl = `${details.imageUrl}${separator}format=svg${qrRetry}`;
  const qrPngUrl = `${details.imageUrl}${separator}format=png${qrRetry}`;
  const amountLabel = t("orderVietQrAmount");
  const bankLogoSrc = getBankLogoSrc(details.bankCode);
  const formattedAmount = formatPrice(details.amount, locale, "VND");
  const copyMessage = copyError ? t("orderVietQrCopyError") : copiedField ? t("orderVietQrCopied", { field: copiedField }) : "";
  const fields: { label: string; value: string; mobileOnly?: boolean; reference?: boolean; copyable?: boolean }[] = [
    ...(details.bankName ? [{ label: t("orderVietQrReceivingBank"), value: details.bankName, mobileOnly: true, copyable: false }] : []),
    { label: t("orderVietQrAccount"), value: details.accountNumber },
    { label: t("orderVietQrAccountName"), value: details.accountName },
    { label: t("orderVietQrContent"), value: details.transferContent, reference: true },
  ];

  const createdTimestamp = orderCreatedAt ? Date.parse(orderCreatedAt) : Number.NaN;
  const paymentDeadline =
    orderId && !transferReportedAt && Number.isFinite(createdTimestamp)
      ? createdTimestamp + PAYMENT_WINDOW_SECONDS * 1000
      : null;
  const paymentRemaining =
    paymentDeadline === null
      ? null
      : Math.min(PAYMENT_WINDOW_SECONDS, Math.max(0, Math.ceil((paymentDeadline - now) / 1000)));
  const paymentExpired = paymentRemaining === 0;

  useEffect(() => () => clearTimeout(copyTimeout.current), []);

  useEffect(() => {
    if (paymentDeadline === null) return;
    const updateClock = () => {
      const current = Date.now();
      setNow(current);
      if (current >= paymentDeadline) window.clearInterval(timer);
    };
    const timer = window.setInterval(updateClock, 250);
    updateClock();
    return () => window.clearInterval(timer);
  }, [paymentDeadline]);

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      clearTimeout(copyTimeout.current);
      setCopyError(false);
      setCopiedField(label);
      copyTimeout.current = setTimeout(() => setCopiedField(null), 1800);
    } catch {
      clearTimeout(copyTimeout.current);
      setCopiedField(null);
      setCopyError(true);
    }
  }

  function retryQr() {
    setQrState("loading");
    setQrPreviewFailed(false);
    setAttempt((current) => current + 1);
  }

  const qrError = (
    <div className="flex flex-wrap items-center justify-center gap-2 px-2">
      <p role="alert" className="m-0 text-xs text-muted-foreground">{t("orderVietQrImageError")}</p>
      <Button type="button" variant="outline" className={action} onClick={retryQr}>{t("orderRetry")}</Button>
    </div>
  );

  const qrAmount = (
    <>
      <p className="m-0 mt-1 break-words text-2xl font-semibold leading-tight tracking-tight tabular-nums text-foreground">
        <span className="sr-only">{amountLabel} </span>
        {formattedAmount}
      </p>
      <p className="m-0 mt-1 text-[11px] leading-snug text-muted-foreground">
        {t("orderVietQrTxnReference")}{" "}
        <span className="font-mono text-foreground/80 [overflow-wrap:anywhere]">{details.transferContent}</span>
      </p>
    </>
  );

  const amount = (
    <div className="flex items-end gap-1.5 border-b border-neutral-100 pb-2.5">
      <div className="min-w-0">
        <p className="m-0 text-xs font-medium text-muted-foreground">{amountLabel}</p>
        <p className="m-0 mt-0.5 text-[1.5rem] font-semibold leading-none tracking-tight tabular-nums text-foreground select-text">
          {formattedAmount}
        </p>
      </div>
      <Button type="button" variant="ghost" size="icon"
        className={cn("size-11 shrink-0 rounded-full sm:size-8", copiedField === amountLabel ? "bg-accent text-primary" : "text-muted-foreground")}
        aria-label={t("orderVietQrCopy", { field: amountLabel })} onClick={() => void copy(amountLabel, String(details.amount))}>
        {copiedField === amountLabel ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      </Button>
    </div>
  );
  const transferDetails = (
    <>
      <dl className="m-0 divide-y divide-neutral-200/60 rounded-[0.8rem] bg-neutral-50 px-3">
        {fields.map(({ label, value, mobileOnly, reference, copyable = true }) => (
          <div key={label} className={cn("relative grid min-h-11 min-w-0 content-center py-1 sm:min-h-10 sm:grid-cols-[fit-content(6rem)_minmax(0,1fr)] sm:items-center sm:gap-2",
            copyable && "pr-11 sm:pr-9", mobileOnly && styles.mobileBankField)}>
            <dt className="text-xs leading-tight text-muted-foreground">{label}</dt>
            <dd className="m-0 mt-0.5 min-w-0 text-sm font-semibold leading-snug text-neutral-900 sm:mt-0 sm:text-right">
              <span className={cn("whitespace-pre-wrap [overflow-wrap:anywhere] select-text",
                reference ? "block w-fit max-w-full rounded-md bg-accent px-1.5 py-0.5 font-mono text-xs text-primary sm:ml-auto" : "tabular-nums")}>
                {value}
              </span>
              {copyable && (
                <Button type="button" variant="ghost" size="icon-xs" aria-label={t("orderVietQrCopy", { field: label })}
                  className={cn("absolute top-1/2 right-0 size-11 -translate-y-1/2 rounded-lg text-muted-foreground sm:size-8",
                    copiedField === label && "bg-accent text-primary")}
                  onClick={() => void copy(label, value)}>
                  {copiedField === label ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                </Button>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {!transferReportedAt && (
        <p className="m-0 flex items-start gap-1.5 text-xs leading-snug text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-neutral-500" aria-hidden />
          {t("orderVietQrAutomaticStatus")}
        </p>
      )}
    </>
  );
  const bankPicker = orderId && !transferReportedAt && (
    <div className={cn(styles.mobileOnly, !compactMobile && "mt-1")}>
      <VietQrBankPicker orderId={orderId} amount={details.amount} compact={compactMobile} />
    </div>
  );

  return (
    <>
      <div className={paymentGrid}>
        <div className="grid min-w-0 gap-2.5">
          <header className={cn(compactMobile && !orderId && styles.desktopOnly)}>
            <h2 id={titleId} className={heading}>
              {t(orderId ? "orderVietQrOrderTitle" : "orderVietQrTitle")}
            </h2>
            {orderId ? (
              <p className="m-0 mt-1 flex items-center gap-2 text-xs leading-snug text-muted-foreground" role="status">
                <span aria-hidden className={cn("size-2 rounded-full", transferReportedAt ? "bg-amber-500" : "bg-emerald-500 motion-safe:animate-pulse")} />
                {t(transferReportedAt ? "orderVietQrReviewPending" : "orderVietQrPending")}
              </p>
            ) : (
              <p className="m-0 mt-1 text-sm leading-snug text-muted-foreground">{t("orderVietQrInstructions")}</p>
            )}
          </header>
          {compactMobile && bankPicker}
          {compactMobile && (
            <div className={styles.mobileOnly}>
              <div className="grid min-w-0 gap-2">
                {amount}
                {transferDetails}
              </div>
            </div>
          )}
          {paymentRemaining !== null && (
            <div
              className={cn(
                qrWidth,
                "grid gap-1.5 rounded-xl border px-3 py-2.5",
                paymentExpired ? "border-border bg-muted/60" : "border-primary/20 bg-primary/[0.05]",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <p className={cn("m-0 flex min-w-0 items-center gap-1.5 text-xs leading-snug font-semibold", paymentExpired ? "text-foreground" : "text-primary")}>
                  <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t(paymentExpired ? "orderVietQrPaymentExpired" : "orderVietQrPaymentTimer")}</span>
                </p>
                {!paymentExpired && (
                  <div
                    role="timer"
                    aria-live="off"
                    aria-label={t("orderVietQrPaymentTimer")}
                    className="flex shrink-0 items-center gap-1 font-mono text-sm font-bold tabular-nums"
                  >
                    <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
                      {String(Math.floor(paymentRemaining / 60)).padStart(2, "0")}
                    </span>
                    <span aria-hidden="true" className="text-primary">:</span>
                    <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
                      {String(paymentRemaining % 60).padStart(2, "0")}
                    </span>
                  </div>
                )}
              </div>
              <p className="m-0 text-xs leading-snug text-muted-foreground">
                {t(paymentExpired ? "orderVietQrPaymentExpiredNotice" : "orderVietQrPaymentTimerNotice")}
              </p>
            </div>
          )}
          {transferReportedAt && <VietQrReviewCountdown reportedAt={transferReportedAt} className={qrWidth} />}
          <Dialog open={qrOpen} onOpenChange={setQrOpen}>
            {compactMobile && !transferReportedAt && (
              <div className={styles.mobileOnly}>
                <DialogTrigger render={<Button type="button" variant="outline" className="min-h-11 w-full rounded-lg" />}>
                  <QrCode className="size-4" aria-hidden />
                  {t("orderVietQrShowCode")}
                </DialogTrigger>
              </div>
            )}
            <div className={cn(qrWidth, "rounded-2xl border border-border/80 bg-white px-3.5 pt-3 pb-3.5 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.2)]",
              compactMobile && styles.desktopOnly)}>
              <div className="flex justify-center pb-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={vietQrLogoUrl}
                  alt="VietQR"
                  width={78}
                  height={27}
                  className="h-6 w-auto object-contain"
                />
              </div>

              <div className="relative grid aspect-square w-full place-items-center overflow-hidden rounded-xl border-[1.5px] border-[#1d3566]/80 bg-white p-1.5">
                {qrState !== "error" && (
                  <DialogTrigger render={<button type="button" className="group relative flex size-full items-center justify-center rounded-lg" />}
                    disabled={qrState === "loading"} aria-label={t("orderVietQrZoom")}>
                    <Image src={qrUrl} alt={t("orderVietQrAlt", { number: orderNumber })} width={480} height={480}
                      className={cn("h-auto w-full motion-safe:transition-transform group-hover:scale-[1.03]", qrState !== "ready" && "invisible")}
                      loading="lazy" onLoad={() => setQrState("ready")} onError={() => setQrState("error")} unoptimized />
                    <ZoomIn className="absolute right-1 bottom-1 size-6 rounded-lg bg-neutral-900/90 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
                  </DialogTrigger>
                )}
                {qrState === "loading" && <div role="status" aria-label={t("orderVietQrLoading")} className="absolute inset-2 rounded-lg bg-neutral-100 motion-safe:animate-pulse" />}
                {qrState === "error" && qrError}
              </div>

              <div className="mt-2.5 flex items-center justify-center gap-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/napas-logo.webp"
                  alt="Napas 247"
                  width={52}
                  height={14}
                  className="h-3.5 w-auto object-contain"
                />
                {(bankLogoSrc || details.bankName) && (
                  <>
                    <span className="h-4 w-px bg-[#1d3566]/35" aria-hidden />
                    {bankLogoSrc ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={bankLogoSrc}
                        alt={details.bankName ?? "Bank"}
                        width={64}
                        height={24}
                        className="h-6 w-auto object-contain"
                      />
                    ) : (
                      <span className="text-[11px] font-bold text-[#1d3566]">{details.bankName}</span>
                    )}
                  </>
                )}
              </div>

              <div className="mt-2 space-y-0.5 text-center leading-snug">
                <p className="m-0 text-[11px] font-bold uppercase tracking-tight text-foreground">
                  {details.accountName}
                </p>
                <p className="m-0 text-[11px] font-medium tabular-nums text-foreground/80">
                  {details.accountNumber}
                </p>
                {qrAmount}
              </div>
            </div>
            <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-2xl sm:max-w-[23rem]">
              <DialogTitle className="sr-only">{t("orderVietQrPaymentDetails")}</DialogTitle>
              <div className="flex flex-col items-center px-2 pt-2 pb-1 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={vietQrLogoUrl}
                  alt="VietQR"
                  width={104}
                  height={36}
                  className="h-8 w-auto object-contain"
                />
                {qrPreviewFailed ? (
                  <div className="mt-3">{qrError}</div>
                ) : (
                  <div className="mt-3 w-full max-w-[17rem] overflow-hidden rounded-xl border-[1.5px] border-[#1d3566]/85 bg-white p-2">
                    <Image src={qrPngUrl} alt={t("orderVietQrAlt", { number: orderNumber })} width={480} height={480} unoptimized
                      className="mx-auto h-auto w-full" onError={() => setQrPreviewFailed(true)} />
                  </div>
                )}
                <div className="mt-3.5 flex items-center justify-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/napas-logo.webp"
                    alt="Napas 247"
                    width={64}
                    height={17}
                    className="h-4 w-auto object-contain"
                  />
                  {(bankLogoSrc || details.bankName) && (
                    <>
                      <span className="h-5 w-px bg-[#1d3566]/35" aria-hidden />
                      {bankLogoSrc ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={bankLogoSrc}
                          alt={details.bankName ?? "Bank"}
                          width={76}
                          height={28}
                          className="h-7 w-auto object-contain"
                        />
                      ) : (
                        <span className="text-xs font-bold text-[#1d3566]">{details.bankName}</span>
                      )}
                    </>
                  )}
                </div>
                <p className="m-0 mt-2 text-xs font-bold uppercase tracking-tight text-foreground select-text">
                  {details.accountName}
                </p>
                <VietQrCopyDetails details={details} className="mt-2" />
                {orderId && !qrPreviewFailed && <VietQrSaveButton qrPngUrl={qrPngUrl} className="mt-2 w-full" />}
              </div>
            </DialogContent>
          </Dialog>
        </div>
        <div className="grid min-w-0 gap-2">
          <div className={cn("grid min-w-0 gap-2", compactMobile && styles.desktopOnly)}>
            {amount}
            <h3 className={cn("m-0 flex items-center justify-between gap-2 font-sans text-sm font-semibold text-foreground",
              orderId && "border-l-[3px] border-amber-400 pl-2")}>
              <span className="flex items-center gap-2">
                {orderId && <span aria-hidden="true" className="text-xs text-muted-foreground">1</span>}
                <span>{t("orderVietQrRecipientAccount")}</span>
              </span>
              {details.bankName && (
                <span className={cn("rounded-full bg-neutral-100 px-2.5 py-1 text-right text-xs font-medium leading-tight text-neutral-700 [overflow-wrap:anywhere]", styles.desktopOnly)}>
                  {details.bankName}
                </span>
              )}
            </h3>
            {transferDetails}
          </div>
          {supportAction && <div className="pt-0.5">{supportAction}</div>}
          {!compactMobile && bankPicker}
          {orderId && <VietQrTransferReview orderId={orderId} reportedAt={transferReportedAt ?? null} />}
        </div>
      </div>
      <p role="status" className={cn("fixed right-4 bottom-24 z-50 m-0 max-w-[calc(100%-2rem)] items-center gap-2 rounded-xl bg-neutral-900 px-3 py-2.5 text-xs text-white shadow-lg sm:bottom-5",
        copyMessage ? "flex" : "sr-only", compactMobile && qrOpen && styles.desktopOnly)}>
        {copiedField && <Check className="size-4 text-emerald-300" aria-hidden />}
        {copyMessage}
      </p>
    </>
  );
}
