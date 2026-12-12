import "server-only";

import { findBank } from "vietqr";
import { CassoDeeplinkError, createCassoDeeplinkClient } from "@/lib/casso-deeplink";
import { storefrontCache } from "@/lib/storefront-cache";
import { isCassoLaunchBankAppUrl, isCassoPrefilledBankAppUrl, type BankAction, type VietQrAppPlatform } from "@/lib/vietqr-bank-apps";
import { bankAppReturnPath } from "@/lib/vietqr-checkout-navigation";
import { vietQrMobileUserAgents } from "@/lib/vietqr-mobile-user-agents";
import { buildVietQrPayload, type VietQrConfig } from "@/lib/vietqr";

const publicStarterReturnUrl = "https://open.casso.vn/api-deeplink";

function configuration() {
  const base = URL.parse(process.env.CASSO_BASE_URL?.trim() || "https://openapi.casso.vn");
  const appId = process.env.CASSO_APP_ID?.trim();
  const appSecret = process.env.CASSO_APP_SECRET?.trim();
  const redirectUrl = process.env.CASSO_REDIRECT_URL?.trim() || process.env.CASSO_DEEPLINK_REDIRECT_URL?.trim() || publicStarterReturnUrl;
  const target = URL.parse(redirectUrl);
  if (!appId || !appSecret || base?.protocol !== "https:" || base.username || base.password ||
      target?.protocol !== "https:" || target.username || target.password) return null;

  return { baseUrl: base.origin, appId, appSecret, redirectUrl };
}

const config = configuration();
export const cassoDeeplink = config && createCassoDeeplinkClient(config);

export function isCassoVietQrConfigured() {
  return cassoDeeplink !== null;
}

export function canCreateCassoCheckoutLink(origin: string) {
  return config?.redirectUrl === publicStarterReturnUrl || config?.redirectUrl === `${origin}${bankAppReturnPath}`;
}

export function getCassoVietQrApps(platform: VietQrAppPlatform) {
  if (!cassoDeeplink) throw new CassoDeeplinkError("CASSO_NOT_CONFIGURED", 503);
  const { listApps } = cassoDeeplink;
  return storefrontCache(`casso-vietqr-apps:${platform}`, 300, () => listApps(platform));
}

type CheckoutPayment = {
  appId: string;
  platform: VietQrAppPlatform;
  recipient: VietQrConfig;
  amount: number;
  note: string;
};

async function createHostedBankLink({ appId, recipient, amount, note }: CheckoutPayment) {
  if (!cassoDeeplink) throw new CassoDeeplinkError("CASSO_NOT_CONFIGURED", 503);
  const bankCode = findBank(recipient.bankBin)?.code.toLowerCase();
  if (!bankCode) throw new CassoDeeplinkError("INVALID_PARAM", 400);
  return cassoDeeplink.create({
    app: appId,
    account: recipient.accountNumber,
    bankCode,
    payeeName: recipient.accountName,
    amount,
    note,
  });
}

export async function createCassoCheckoutDeeplink(payment: CheckoutPayment) {
  const apps = await getCassoVietQrApps(payment.platform);
  if (!apps.some((app) => app.app === payment.appId)) {
    throw new CassoDeeplinkError("BANK_APP_UNAVAILABLE", 400);
  }
  return createHostedBankLink(payment);
}

async function resolveBankLink(payment: CheckoutPayment) {
  const deeplinkUrl = await createHostedBankLink(payment);
  const redirect = await fetch(deeplinkUrl, {
    headers: { "User-Agent": vietQrMobileUserAgents[payment.platform] },
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(4_000),
  });
  if (redirect.status === 429) throw new CassoDeeplinkError("rate_limited", 429);
  return [301, 302, 303, 307, 308].includes(redirect.status) ? redirect.headers.get("location") : null;
}

export async function getCassoOrderBankAction(payment: CheckoutPayment, origin: string): Promise<BankAction> {
  if (!cassoDeeplink) return { kind: "manual" };
  const { appId, platform, recipient, amount, note } = payment;
  const app = (await getCassoVietQrApps(platform)).find((app) => app.app === appId);
  if (!app) return { kind: "manual" };

  if (app.autofill === 0) {
    const href = await storefrontCache(`casso-bank-launch:${platform}:${appId}`, 300, async () => {
      const target = await resolveBankLink(payment);
      return target && isCassoLaunchBankAppUrl(target, platform) ? target : null;
    });
    return href ? { kind: "launch_only", href } : { kind: "manual" };
  }

  if (!canCreateCassoCheckoutLink(origin)) return { kind: "manual" };

  const href = await resolveBankLink(payment);
  const qrPayload = buildVietQrPayload(recipient, amount, note);
  return href && isCassoPrefilledBankAppUrl(href, appId, platform, qrPayload)
    ? { kind: "prefilled", href }
    : { kind: "manual" };
}
