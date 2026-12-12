"use client";

import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Check, ChevronDown, Landmark, Plus } from "lucide-react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { detectVietQrAppPlatform, findSelectedVietQrBankApp, requestOrderBankAction, searchVietQrBankApps, type VietQrAppPlatform, type VietQrBankApp } from "@/lib/vietqr-bank-apps";
import { bankAppReturnCookie, bankAppReturnPath } from "@/lib/vietqr-checkout-navigation";
import { offlineVietQrApps } from "@/lib/vietqr-offline-directory";
import { checkoutOutlineAction } from "./checkout-layout";

const selectedBankKey = "auria-vietqr-bank-app";
const mobileQuery = "(width < 640px), (hover: none) and (pointer: coarse)";
const popularBankOrder = new Map(["acb", "mb", "bidv", "icb", "ocb", "vcb", "tcb"].map((appId, index) => [appId, index]));
const shortcutClass = "relative flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-sm border px-1 py-1 text-center text-[11px] leading-tight font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50";

function bankPriority(app: VietQrBankApp) {
  return popularBankOrder.get(app.appId) ?? popularBankOrder.size;
}

function subscribeToMobile(callback: () => void) {
  const query = window.matchMedia(mobileQuery);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function useVietQrMobileLayout() {
  return useSyncExternalStore(subscribeToMobile, () => matchMedia(mobileQuery).matches, () => false);
}

function BankLogo({ bank, compact }: { bank: VietQrBankApp; compact?: boolean }) {
  const [state, setState] = useState<"loading" | "ready" | "unavailable">("loading");
  return (
    <span className={cn("relative grid shrink-0 place-items-center",
      compact ? "h-8 w-full max-w-14" : "h-9 w-12 rounded-sm border border-border bg-background px-1.5")}>
      {state !== "ready" && <Landmark aria-hidden className="absolute size-4 text-muted-foreground" />}
      {bank.logoUrl && state !== "unavailable" && (
        <Image src={bank.logoUrl} alt="" width={56} height={32} unoptimized loading="lazy"
          className={cn("w-full object-contain", compact ? "max-h-8" : "max-h-7", state !== "ready" && "opacity-0")}
          onLoad={() => setState("ready")} onError={() => setState("unavailable")} />
      )}
    </span>
  );
}

export function VietQrBankPicker({ orderId, amount, compact }: {
  orderId: string;
  amount: number;
  compact?: boolean;
}) {
  const t = useTranslations("Account");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const mobile = useVietQrMobileLayout();
  const [platformOverride, setPlatformOverride] = useState<VietQrAppPlatform | null>(null);
  const detectedPlatform = mobile ? detectVietQrAppPlatform(navigator) : null;
  const platform = mobile ? detectedPlatform ?? platformOverride : null;
  const [savedBankId, setSavedBankId] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const banksQuery = useQuery({
    queryKey: ["checkout", "vietqr", "bank-apps", platform],
    enabled: Boolean(platform),
    queryFn: async ({ signal }): Promise<VietQrBankApp[]> => {
      const response = await fetch(`/api/checkout/vietqr/banks?platform=${platform}`, { signal });
      if (!response.ok) throw new Error("Bank directory unavailable");
      return (await response.json()).banks;
    },
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const banks = banksQuery.data?.length ? banksQuery.data : offlineVietQrApps;
  const selectedBank = findSelectedVietQrBankApp(banks, savedBankId);
  const { data: bankAction, error: actionError, isFetching: preparingAction, refetch: refreshAction } = useQuery({
    queryKey: ["order-bank-link", orderId, selectedBank?.appId, platform, amount],
    queryFn: selectedBank && platform
      ? ({ signal }) => requestOrderBankAction(orderId, { payerBank: selectedBank.appId, platform }, signal)
      : skipToken,
    staleTime: 60_000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const expiresAt = bankAction?.kind === "prefilled" && bankAction.expiresAt ? Date.parse(bankAction.expiresAt) : null;
  const link = !actionError && bankAction && bankAction.kind !== "manual" && (expiresAt === null || expiresAt > Date.now())
    ? bankAction : undefined;
  const prioritizedBanks = [...banks].sort((left, right) => left.type - right.type || bankPriority(left) - bankPriority(right));
  const prefilledShortcuts = prioritizedBanks.filter((bank) => bank.type === 1).slice(0, 5);
  const bankShortcuts = [
    ...prefilledShortcuts,
    ...prioritizedBanks.filter((bank) => popularBankOrder.has(bank.appId) && !prefilledShortcuts.includes(bank)),
  ].slice(0, 7);
  const selectedOtherBank = selectedBank && !bankShortcuts.includes(selectedBank) ? selectedBank : undefined;
  const results = searchVietQrBankApps(prioritizedBanks, search);

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(selectedBankKey) ?? "";
      setSavedBankId((current) => current || stored);
    } catch {
      // Selection can still be made when browser storage is unavailable.
    }
  }, []);

  useEffect(() => {
    if (expiresAt === null) return;
    const delay = Math.max(0, Math.min(expiresAt - Date.now(), 2_147_483_647));
    const timer = window.setTimeout(() => void refreshAction(), delay);
    return () => window.clearTimeout(timer);
  }, [expiresAt, refreshAction]);

  useEffect(() => {
    if (actionError?.message === "ORDER_NOT_PAYABLE") {
      void queryClient.invalidateQueries({ queryKey: ["order", orderId], exact: true });
    }
  }, [actionError, orderId, queryClient]);

  function changePicker(open: boolean) {
    setPickerOpen(open);
    if (!open) setSearch("");
  }

  function selectBank(bank: VietQrBankApp) {
    setSavedBankId(bank.appId);
    changePicker(false);
    try {
      sessionStorage.setItem(selectedBankKey, bank.appId);
    } catch {
      // Persistence is optional for the handoff.
    }
  }

  function rememberBankReturn() {
    const value = encodeURIComponent(`${locale}:${orderId}`);
    document.cookie = `${bankAppReturnCookie}=${value}; Path=${bankAppReturnPath}; Max-Age=1800; SameSite=Lax; Secure`;
  }

  if (!mobile) return null;
  const platformSelect = !detectedPlatform && (
    <select value={platform ?? ""} aria-label={t("orderVietQrBankPlatform")}
      onChange={(event) => setPlatformOverride(event.target.value === "ios" ? "ios" : "android")}
      className={cn("min-h-11 shrink-0 rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground",
        platform && "w-24")}>
      <option value="" disabled>{t("orderVietQrBankSelectPlatform")}</option>
      <option value="ios">iOS</option>
      <option value="android">Android</option>
    </select>
  );
  if (!platform) return (
    <div className="flex items-center justify-between gap-2">
      <p className="m-0 text-xs font-medium text-muted-foreground">{t("orderVietQrChooseApp")}</p>
      {platformSelect}
    </div>
  );
  const bankActionClass = compact
    ? "min-h-11 w-full gap-2 rounded-xl px-3 py-2 text-center text-sm leading-snug font-semibold whitespace-normal"
    : cn(checkoutOutlineAction, "min-h-11");
  return (
    <div className="grid gap-1.5">
      <Dialog open={pickerOpen} onOpenChange={changePicker}>
        {compact ? (
          <div className="mb-1 grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="m-0 text-xs font-medium text-muted-foreground">{t("orderVietQrChooseApp")}</p>
              {platformSelect}
            </div>
            <div role="group" aria-label={t("orderVietQrPopularBanks")} className="grid grid-cols-4 gap-1.5">
              {bankShortcuts.map((bank) => (
                <button key={bank.appId} type="button" aria-label={bank.name} aria-pressed={bank.appId === selectedBank?.appId}
                  onClick={() => selectBank(bank)}
                  className={cn(shortcutClass, "border-border bg-card aria-pressed:border-primary/65 aria-pressed:bg-accent aria-pressed:text-primary")}>
                  <BankLogo key={platform} bank={bank} compact />
                  <span className="line-clamp-2 max-w-full break-words">{bank.name}</span>
                  {bank.appId === selectedBank?.appId && <Check className="absolute top-0.5 right-0.5 size-3" aria-hidden />}
                </button>
              ))}
              {banks.length > bankShortcuts.length && (
                <DialogTrigger
                  render={<button type="button" className={cn(shortcutClass, selectedOtherBank ? "border-primary bg-accent text-primary" : "border-border bg-card")} />}
                  aria-label={selectedOtherBank ? `${t("orderVietQrOtherBanks")} · ${selectedOtherBank.name}` : t("orderVietQrOtherBanks")}>
                  {selectedOtherBank ? (
                    <>
                      <BankLogo key={`${platform}:${selectedOtherBank.appId}`} bank={selectedOtherBank} compact />
                      <span className="line-clamp-2 max-w-full break-words">{selectedOtherBank.name}</span>
                    </>
                  ) : (
                    <>
                      <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 truncate">{t("orderVietQrMoreBanks")}</span>
                    </>
                  )}
                  {selectedOtherBank && <Check className="absolute top-0.5 right-0.5 size-3" aria-hidden />}
                </DialogTrigger>
              )}
            </div>
          </div>
        ) : (
          <div className={cn("grid gap-2", platformSelect && "grid-cols-[minmax(0,1fr)_auto]")}>
            <DialogTrigger render={<button type="button" className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-[12px] border border-neutral-300 bg-white px-3 text-left text-sm text-neutral-900 hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-ring" />}
              aria-label={t("orderVietQrBankPlaceholder")}>
              {selectedBank && <BankLogo key={`${platform}:${selectedBank.appId}`} bank={selectedBank} />}
              <span className="min-w-0 flex-1 truncate font-medium">{selectedBank?.name ?? t("orderVietQrChooseApp")}</span>
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </DialogTrigger>
            {platformSelect}
          </div>
        )}
        <DialogContent className="top-auto bottom-0 max-w-full translate-y-0 gap-0 overflow-hidden rounded-t-[1.25rem] rounded-b-none p-0 sm:top-1/2 sm:bottom-auto sm:max-w-md sm:-translate-y-1/2 sm:rounded-[1.25rem]">
          <div className="border-b border-border px-4 pt-4 pb-3 pr-12">
            <DialogTitle className="m-0 font-sans text-base font-semibold">{t("orderVietQrBankPlaceholder")}</DialogTitle>
            <DialogDescription className="sr-only">{t("orderVietQrBankPickerHint")}</DialogDescription>
          </div>
          <Command shouldFilter={false} className="rounded-none! px-2 pt-2 pb-3 **:data-[slot=input-group]:h-11!">
            <CommandInput value={search} onValueChange={setSearch} placeholder={t("orderVietQrBankSearch")}
              aria-label={t("orderVietQrBankSearch")} className="min-h-11 text-base" />
            <CommandList className="mt-1 max-h-[min(52dvh,28rem)] overscroll-contain px-0.5">
              <CommandEmpty className="px-3 text-muted-foreground">{t("orderVietQrBankNoResults")}</CommandEmpty>
              {results.map((bank) => (
                <CommandItem key={bank.appId} value={bank.appId} onSelect={() => selectBank(bank)}
                  data-checked={bank.appId === selectedBank?.appId} className="min-h-14 cursor-pointer gap-2.5 px-2.5">
                  <BankLogo key={platform} bank={bank} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{bank.name}</span>
                  {bank.appId === selectedBank?.appId && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
      {banksQuery.isLoading && <p role="status" className="sr-only">{t("orderVietQrBankListLoading")}</p>}
      {banksQuery.isError && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="m-0 text-xs text-muted-foreground" role="status">{t("orderVietQrBankOfflineList")}</p>
          <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => void banksQuery.refetch()}>{t("orderRetry")}</Button>
        </div>
      )}
      {selectedBank && link && (
        <a href={link.href}
          onClick={link.kind === "prefilled" ? rememberBankReturn : undefined}
          className={cn(buttonVariants({ variant: compact ? "default" : "outline", size: "sm" }), bankActionClass)}>
          {t(link.kind === "prefilled" ? "orderVietQrOpenAppToPay" : "orderVietQrOpenSelectedApp", { app: selectedBank.name })}
          <ArrowUpRight className="size-4" aria-hidden />
        </a>
      )}
      {selectedBank && preparingAction && !link && (
        <p role="status" className="grid min-h-11 content-center rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">
          {t("orderVietQrPreparingApp", { app: selectedBank.name })}
        </p>
      )}
      {actionError && !preparingAction && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="m-0 text-xs text-destructive">
            {t(actionError.message === "CASSO_DEEPLINK_LIMIT" ? "orderVietQrBankLimit" : "orderVietQrSignedLinkError")}
          </p>
          {actionError.message !== "CASSO_DEEPLINK_LIMIT" && (
            <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => void refreshAction()}>{t("orderRetry")}</Button>
          )}
        </div>
      )}
      {selectedBank && (bankAction || actionError) && (
        <p role="status" className="m-0 text-xs leading-snug text-muted-foreground">
          {t(
            link?.kind === "prefilled" ? "orderVietQrBankFallback"
              : link?.kind === "launch_only" ? "orderVietQrBankLaunchHint"
              : "orderVietQrBankManual",
            { app: selectedBank.name },
          )}
        </p>
      )}
    </div>
  );
}
