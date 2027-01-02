"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MessageCircleMore,
  Phone,
  ShieldCheck,
  X,
} from "lucide-react";

import {
  setInitialZaloPassword,
  signInWithZaloOtp,
} from "@/app/actions/zalo-auth";
import { sendZaloAccountPhoneCode, verifyZaloAccountPhoneCode } from "@/app/actions/zalo-phone";
import { PhonePasswordLoginForm } from "@/components/auth/phone-password-login-form";
import { OtpCodeInput } from "@/components/auth/otp-code-input";
import { ZaloSignInButton } from "@/components/auth/zalo-sign-in-button";
import { formatVietnamesePhone, isValidVietnamesePhone } from "@/lib/auth/phone-otp";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type ZaloLoginDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void | Promise<void>;
  showPasswordLogin?: boolean;
  orderConfirmation?: { phone: string };
  accountPhone?: "add" | "change";
  onZaloWebSignIn?: () => void;
};

type SendOtpResponse = {
  success: boolean;
  code?: string;
  retryAfterSeconds?: number;
  data?: {
    phone: string;
    expiresInSeconds: number;
    resendAfterSeconds: number;
  };
};

class ZaloLoginError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = "ZaloLoginError";
  }
}

async function sendSignInCode(phone: string): Promise<SendOtpResponse> {
  const response = await fetch("/api/auth/zalo/send-otp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone }),
  });
  const result = (await response.json()) as SendOtpResponse;
  return response.ok ? result : { ...result, success: false };
}

export function ZaloLoginDialog({
  open,
  onOpenChange,
  onSuccess,
  showPasswordLogin = false,
  orderConfirmation,
  accountPhone,
  onZaloWebSignIn,
}: ZaloLoginDialogProps) {
  const t = useTranslations("ZaloLogin");
  const loginT = useTranslations("Login");
  const verifyAccountPhone = Boolean(accountPhone);
  const changeAccountPhone = accountPhone === "change";
  const initialPhone = orderConfirmation?.phone ?? "";
  const sendOnOpen = Boolean(orderConfirmation && isValidVietnamesePhone(initialPhone));
  const [step, setStep] = useState<"phone" | "otp" | "password">(sendOnOpen ? "otp" : "phone");
  const [phone, setPhone] = useState(initialPhone);
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loginMode, setLoginMode] = useState<"zalo" | "password">("zalo");
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const waitingToResend = resendSeconds > 0;
  const pendingAuthCompleteRef = useRef(false);
  const wasOpen = useRef(false);
  const isPhoneValid = isValidVietnamesePhone(phone);

  const finishLogin = async () => {
    pendingAuthCompleteRef.current = false;
    await onSuccess?.();
    resetDialog();
    onOpenChange(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      if (verifyOtpMutation.isPending || savePasswordMutation.isPending) return;
      if (pendingAuthCompleteRef.current) {
        void finishLogin();
        return;
      }
      if (step === "otp") {
        setOtp("");
        verifyOtpMutation.reset();
      } else {
        resetDialog();
      }
    }
    onOpenChange(nextOpen);
  };

  useEffect(() => {
    if (!open || !waitingToResend) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [open, waitingToResend]);

  function resetDialog() {
    setStep(sendOnOpen ? "otp" : "phone");
    setPhone(initialPhone);
    setOtp("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setLoginMode("zalo");
    setResendAt(0);
    sendOtpMutation.reset();
    verifyOtpMutation.reset();
    savePasswordMutation.reset();
  }

  const sendOtpMutation = useMutation({
    mutationFn: async (requestedPhone: string) => {
      const result: SendOtpResponse = verifyAccountPhone
        ? await sendZaloAccountPhoneCode(requestedPhone, changeAccountPhone)
        : await sendSignInCode(requestedPhone);

      if (!result.success || !result.data) {
        if (result.retryAfterSeconds) {
          setResendAt(Date.now() + result.retryAfterSeconds * 1000);
        }
        throw new ZaloLoginError(result.code || "OTP_DELIVERY_UNAVAILABLE");
      }

      return { ...result.data, expiresAt: Date.now() + result.data.expiresInSeconds * 1000 };
    },
    onSuccess: (data) => {
      setPhone(data.phone);
      setResendAt(Date.now() + data.resendAfterSeconds * 1000);
    },
  });

  const { mutate: sendOtp, data: delivery, isIdle: hasNotSent } = sendOtpMutation;
  useEffect(() => {
    const opening = open && !wasOpen.current;
    wasOpen.current = open;
    if (!opening || step !== "otp") return;
    const time = Date.now();
    const expired = delivery && delivery.expiresAt <= time;
    if (sendOnOpen && (hasNotSent || (expired && resendAt <= time))) sendOtp(phone);
    if (!sendOnOpen && expired) setStep("phone");
  }, [open, step, sendOnOpen, hasNotSent, delivery, resendAt, sendOtp, phone]);

  const verifyOtpMutation = useMutation({
    mutationFn: async () => {
      const result = verifyAccountPhone
        ? await verifyZaloAccountPhoneCode(phone, otp)
        : await signInWithZaloOtp(phone, otp);

      if (!result.success) {
        throw new ZaloLoginError(result.code);
      }

      return result;
    },
    onSuccess: async (result) => {
      if ("needsPasswordSetup" in result && result.needsPasswordSetup && !orderConfirmation) {
        pendingAuthCompleteRef.current = true;
        setPassword("");
        setConfirmPassword("");
        savePasswordMutation.reset();
        setStep("password");
        return;
      }
      await finishLogin();
    },
  });

  const savePasswordMutation = useMutation({
    mutationFn: async () => {
      if (password.length < 8) {
        throw new ZaloLoginError("PASSWORD_TOO_SHORT");
      }
      if (password.length > 72) {
        throw new ZaloLoginError("PASSWORD_TOO_LONG");
      }
      if (password !== confirmPassword) {
        throw new ZaloLoginError("PASSWORDS_DO_NOT_MATCH");
      }

      const result = await setInitialZaloPassword(password, confirmPassword);
      if (!result.success) {
        throw new ZaloLoginError(result.code);
      }
      return result;
    },
    onSuccess: finishLogin,
  });

  const currentError =
    step === "password"
      ? savePasswordMutation.error
      : verifyOtpMutation.error || sendOtpMutation.error;
  const errorCode =
    currentError instanceof ZaloLoginError
      ? currentError.code
      : currentError
        ? "UNKNOWN"
        : null;
  const errorMessage = errorCode
    ? t.has(`errors.${errorCode}`)
      ? t(`errors.${errorCode}`)
      : t("errors.UNKNOWN")
    : null;
  const canVerifyOtp =
    isPhoneValid && otp.length === 6 && !sendOtpMutation.isPending && !verifyOtpMutation.isPending;

  const submitPhone = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isPhoneValid || sendOtpMutation.isPending) return;
    setStep("otp");
    setOtp("");
    sendOtpMutation.reset();
    verifyOtpMutation.reset();
    sendOtp(phone);
  };

  const submitOtp = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canVerifyOtp) return;
    verifyOtpMutation.mutate();
  };

  const submitInitialPassword = (event: React.FormEvent) => {
    event.preventDefault();
    savePasswordMutation.mutate();
  };

  const resendOtp = () => {
    if (resendSeconds > 0 || sendOtpMutation.isPending || verifyOtpMutation.isPending) return;
    setOtp("");
    sendOtpMutation.reset();
    verifyOtpMutation.reset();
    sendOtp(phone);
  };

  const changeOtpPhone = () => {
    setStep("phone");
    setOtp("");
    setResendAt(0);
    sendOtpMutation.reset();
    verifyOtpMutation.reset();
  };

  const isOtpStep = loginMode === "zalo" && step === "otp";
  const compactDialog = isOtpStep || Boolean(orderConfirmation);
  const isSendingOtp = isOtpStep && (sendOtpMutation.isPending || sendOtpMutation.isIdle);
  const otpDescription = isSendingOtp ? "otpSending" : sendOtpMutation.isSuccess ? "otpDescription" : "otpDestination";
  const displayPhone = formatVietnamesePhone(phone.replace(/\D/g, ""));
  const phoneTitle = verifyAccountPhone
    ? changeAccountPhone ? "changePhone" : "addPhoneTitle"
    : orderConfirmation ? "phoneLabel" : "title";

  return (
    <Dialog
      open={open}
      onOpenChange={handleOpenChange}
    >
      <DialogContent
        className="max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[420px] gap-0 overflow-y-auto rounded-2xl border border-border/75 bg-white p-0 shadow-2xl ring-0"
        showCloseButton={false}
      >
        {compactDialog ? (
          <DialogClose className="absolute top-2 right-2 grid size-10 place-items-center rounded-sm text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">
            <X className="size-5" aria-hidden="true" />
            <span className="sr-only">{t("close")}</span>
          </DialogClose>
        ) : (
          <div className="flex items-center justify-between border-b border-border/60 px-5 py-3.5">
            {loginMode === "password" ? (
              <button
                type="button"
                onClick={() => {
                  setLoginMode("zalo");
                  setStep("phone");
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-background text-foreground/75 transition-colors hover:bg-muted hover:text-foreground"
                aria-label={t("zaloAlternative")}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : (
              <div className="h-9 w-9" />
            )}

            <div className="flex items-center gap-2 text-primary">
              <MessageCircleMore className="h-5 w-5" />
              <span className="text-xs font-bold uppercase tracking-[0.14em]">
                {t("brand")}
              </span>
            </div>

            <DialogClose className="flex h-9 w-9 items-center justify-center rounded-full border border-border/70 bg-background text-foreground/75 transition-colors hover:bg-muted hover:text-foreground">
              <X className="h-4 w-4" />
              <span className="sr-only">{t("close")}</span>
            </DialogClose>
          </div>
        )}

        <div className={compactDialog ? "px-4 pt-5 pb-3 sm:px-5" : "p-6"}>
          <DialogHeader className={compactDialog ? "mb-3 gap-1.5" : "mb-5 text-center"}>
            {!compactDialog && (
              <div className="mx-auto mb-1.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/15 bg-primary/[0.06] text-primary">
                {loginMode === "password" || step === "password" ? <KeyRound className="h-5 w-5" /> : <Phone className="h-5 w-5" />}
              </div>
            )}
            <DialogTitle className={compactDialog ? "m-0 pr-9 font-sans text-xl leading-tight font-bold" : "text-xl font-bold leading-tight"}>
              {loginMode === "password"
                ? t("passwordAlternative")
                : step === "phone"
                  ? t(phoneTitle)
                  : step === "otp"
                    ? t("otpTitle")
                    : t("passwordTitle")}
            </DialogTitle>
            {verifyAccountPhone && step === "phone" && (
              <DialogDescription>{t(changeAccountPhone ? "changePhoneDescription" : "addPhoneDescription")}</DialogDescription>
            )}
            {isOtpStep && (
              <>
                <DialogDescription aria-live="polite">
                  {t.rich(otpDescription, {
                    number: displayPhone,
                    phone: (number) => (
                      <strong className="font-semibold whitespace-nowrap text-foreground tabular-nums">{number}</strong>
                    ),
                  })}
                </DialogDescription>
                <button
                  type="button"
                  onClick={changeOtpPhone}
                  disabled={isSendingOtp || verifyOtpMutation.isPending}
                  className="min-h-9 self-start rounded-sm text-sm font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary disabled:text-muted-foreground disabled:no-underline"
                >
                  {t("changePhone")}
                </button>
              </>
            )}
            {loginMode === "zalo" && step === "password" && (
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t("passwordDescription")}
              </p>
            )}
          </DialogHeader>

          {loginMode === "password" ? (
            <div>
              <PhonePasswordLoginForm onSuccess={finishLogin} />
              <div className="mt-4 border-t border-border pt-3 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setLoginMode("zalo");
                    setStep("phone");
                  }}
                  className="text-xs font-semibold text-primary transition-colors hover:underline"
                >
                  {t("zaloAlternative")}
                </button>
              </div>
            </div>
          ) : step === "phone" ? (
            <div>
              <form onSubmit={submitPhone} className="space-y-3">
                <label className="block space-y-1.5">
                  <span className={orderConfirmation ? "sr-only" : "text-xs font-bold uppercase tracking-[0.08em] text-foreground/70"}>
                    {t("phoneLabel")}
                  </span>
                  <Input
                    value={phone}
                    onChange={(event) => {
                      setPhone(event.target.value);
                      sendOtpMutation.reset();
                    }}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder={t("phonePlaceholder")}
                    className="h-12 rounded-lg text-base"
                    aria-invalid={Boolean(errorMessage)}
                    autoFocus
                  />
                </label>

                {errorMessage && (
                  <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
                    {errorMessage}
                  </p>
                )}

                <Button
                  type="submit"
                  className="h-12 w-full rounded-lg font-semibold"
                  disabled={sendOtpMutation.isPending || !isPhoneValid}
                >
                  {sendOtpMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {t("sending")}
                    </>
                  ) : (
                    t("sendCode")
                  )}
                </Button>

                {!orderConfirmation && (
                  <p className="flex items-start justify-center gap-1.5 pt-0.5 text-center text-xs leading-relaxed text-muted-foreground">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/70" />
                    <span>{t("securityNote")}</span>
                  </p>
                )}
              </form>

              {showPasswordLogin && (
                <div className="mt-4 border-t border-border/60 pt-3 text-center">
                  <button
                    type="button"
                    onClick={() => setLoginMode("password")}
                    className="text-xs font-semibold text-muted-foreground transition-colors hover:text-primary hover:underline"
                  >
                    {t("passwordAlternative")}
                  </button>
                </div>
              )}
              {onZaloWebSignIn && (
                <ZaloSignInButton type="button" onClick={onZaloWebSignIn} className="mt-3">
                  {loginT("continueWithZalo")}
                </ZaloSignInButton>
              )}
            </div>
          ) : step === "otp" ? (
            <form onSubmit={submitOtp} className="space-y-3">
              <OtpCodeInput
                value={otp}
                onChange={(value) => {
                  setOtp(value);
                  verifyOtpMutation.reset();
                }}
                label={t("otpLabel")}
                placeholder={t("otpPlaceholder")}
                invalid={verifyOtpMutation.isError}
                disabled={verifyOtpMutation.isPending}
              />

              {errorMessage && (
                <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
                  {errorMessage}
                </p>
              )}

              <Button
                type="submit"
                className="h-12 w-full rounded-sm font-semibold"
                disabled={!canVerifyOtp}
              >
                {verifyOtpMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t("verifying")}
                  </>
                ) : t(verifyAccountPhone ? "verifyPhone" : orderConfirmation ? "verifyOrder" : "verify")}
              </Button>

              <div className="flex flex-wrap items-center justify-center gap-x-1 text-sm text-muted-foreground">
                {resendSeconds === 0 && !isSendingOtp && <span>{t("resendPrompt")}</span>}
                <button
                  type="button"
                  onClick={resendOtp}
                  disabled={resendSeconds > 0 || isSendingOtp || verifyOtpMutation.isPending}
                  className="min-h-9 rounded-sm font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary disabled:text-muted-foreground disabled:no-underline"
                >
                  {resendSeconds > 0 ? t("resendIn", { seconds: resendSeconds }) : t("resend")}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={submitInitialPassword} className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-bold uppercase tracking-[0.08em] text-foreground/70">
                  {t("passwordLabel")}
                </span>
                <span className="relative block">
                  <Input
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      savePasswordMutation.reset();
                    }}
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder={t("passwordPlaceholder")}
                    className="h-12 rounded-lg pr-12 text-base"
                    aria-invalid={Boolean(errorMessage)}
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                    aria-label={
                      showPassword ? loginT("hidePassword") : loginT("showPassword")
                    }
                    aria-pressed={showPassword}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </span>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold uppercase tracking-[0.08em] text-foreground/70">
                  {t("passwordConfirmationLabel")}
                </span>
                <span className="relative block">
                  <Input
                    value={confirmPassword}
                    onChange={(event) => {
                      setConfirmPassword(event.target.value);
                      savePasswordMutation.reset();
                    }}
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder={t("passwordPlaceholder")}
                    className="h-12 rounded-lg pr-12 text-base"
                    aria-invalid={Boolean(errorMessage)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((visible) => !visible)}
                    className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                    aria-label={
                      showConfirmPassword
                        ? loginT("hidePassword")
                        : loginT("showPassword")
                    }
                    aria-pressed={showConfirmPassword}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </span>
              </label>

              {errorMessage && (
                <p className="rounded-lg border border-destructive/20 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive">
                  {errorMessage}
                </p>
              )}

              <Button
                type="submit"
                className="h-12 w-full rounded-lg font-semibold"
                disabled={
                  savePasswordMutation.isPending ||
                  password.length === 0 ||
                  confirmPassword.length === 0
                }
              >
                {savePasswordMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t("savingPassword")}
                  </>
                ) : (
                  <>
                    <Check className="mr-2 h-4 w-4" />
                    {t("savePassword")}
                  </>
                )}
              </Button>

              <button
                type="button"
                onClick={() => void finishLogin()}
                disabled={savePasswordMutation.isPending}
                className="w-full py-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
              >
                {t("skipPassword")}
              </button>
            </form>
          )}
          {verifyAccountPhone && (
            <button
              type="button"
              className="mt-3 min-h-10 w-full text-sm font-semibold text-muted-foreground hover:underline"
              onClick={() => handleOpenChange(false)}
              disabled={verifyOtpMutation.isPending}
            >
              {t(changeAccountPhone ? "close" : "skipPhoneVerification")}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
