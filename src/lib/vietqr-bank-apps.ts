import bankDirectory from "@/lib/vietqr-bank-directory.json";
import { z } from "zod";

export const vietQrAppPlatform = z.enum(["ios", "android"]);
export const vietQrAppId = z.string().max(80).regex(/^[a-z0-9._-]+$/i);
export const bankLinkInputSchema = z.object({ payerBank: vietQrAppId, platform: vietQrAppPlatform }).strict();

export type VietQrAppPlatform = z.infer<typeof vietQrAppPlatform>;

type BrowserPlatform = Pick<Navigator, "platform" | "userAgent" | "maxTouchPoints"> & {
  userAgentData?: { platform?: string };
};

export function detectVietQrAppPlatform(browser: BrowserPlatform): VietQrAppPlatform | null {
  const reported = browser.userAgentData?.platform?.toLowerCase();
  if (reported === "android" || reported === "ios") return reported;

  const platform = `${browser.platform} ${browser.userAgent}`;
  if (/\bAndroid\b/i.test(platform)) return "android";
  if (/\b(?:iPhone|iPad|iPod|iOS)\b/i.test(platform)) return "ios";
  if (browser.maxTouchPoints > 1 && /\b(?:MacIntel|Macintosh)\b/i.test(platform)) return "ios";
  return null;
}

export type VietQrBankApp = {
  appId: string;
  name: string;
  bankName: string;
  shortName: string;
  logoUrl: string;
  type: 1 | 2;
  bankNo?: string;
  bankCode?: string;
};

function foldBankSearch(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/đ/g, "d").trim().replace(/\s+/g, " ");
}

const directoryByAlias = new Map(bankDirectory.flatMap((bank) =>
  [bank.code, bank.bin, bank.shortName, bank.name].map((alias) => [foldBankSearch(alias), bank] as const),
));

export function searchVietQrBankApps(apps: VietQrBankApp[], search: string) {
  const query = foldBankSearch(search);
  if (!query) return apps;

  const terms = query.split(" ");
  return apps.flatMap((app) => {
    const bank = directoryByAlias.get(foldBankSearch(app.bankCode ?? app.bankNo ?? app.bankName))
      ?? directoryByAlias.get(foldBankSearch(app.shortName));
    const aliases = [app.name, app.appId, app.bankName, app.shortName, app.bankNo, bank?.code, bank?.bin, bank?.shortName]
      .map((alias) => foldBankSearch(alias ?? ""));
    const text = aliases.join(" ");
    if (!terms.every((term) => text.includes(term))) return [];

    const rank = aliases.includes(query) ? 2 : Number(aliases.some((alias) => alias.startsWith(query)));
    return [{ app, rank }];
  }).sort((a, b) => b.rank - a.rank).map(({ app }) => app);
}

export function findSelectedVietQrBankApp(apps: VietQrBankApp[], appId?: string) {
  if (!appId) return undefined;
  const exact = apps.find((app) => app.appId === appId);
  if (exact) return exact;

  // Older selections stored a BIN or short name. Restore them when they identify one app.
  const legacy = apps.filter((app) => app.bankNo === appId || app.shortName === appId);
  return legacy.length === 1 ? legacy[0] : undefined;
}

const bankActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("prefilled"), href: z.string(), expiresAt: z.string().datetime({ offset: true }).optional() }),
  z.object({ kind: z.literal("launch_only"), href: z.string().refine(isNativeBankAppUrl) }),
  z.object({ kind: z.literal("manual") }),
]);

export type BankAction = z.infer<typeof bankActionSchema>;

export async function requestOrderBankAction(
  orderId: string,
  selection: z.infer<typeof bankLinkInputSchema>,
  signal: AbortSignal,
): Promise<BankAction> {
  const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/bank-link`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(selection),
    cache: "no-store",
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "BANK_LINK_UNAVAILABLE");
  const action = bankActionSchema.safeParse(data);
  if (!action.success) throw new Error("INVALID_BANK_LINK");
  if (action.data.kind === "prefilled") {
    const app = selection.payerBank.toLowerCase();
    const valid = app === "acb" || app === "ocb"
      ? isCassoPrefilledBankAppUrl(action.data.href, app, selection.platform)
      : isNativeBankAppUrl(action.data.href);
    if (!valid) throw new Error("INVALID_BANK_LINK");
  }
  return action.data;
}

const publicQueryFields = new Set(["app", "ba", "am", "tn", "bn", "url"]);
const acbQrPath = "/external/transactions/v1/qrcode";
const acbIntent = "#Intent;scheme=acbone;package=mobile.acb.com.vn;end";

export function isAcbPaymentUri(value: string, platform: VietQrAppPlatform = "ios", expectedQrPayload?: string) {
  if (!isNativeBankAppUrl(value)) return false;

  try {
    const url = new URL(value);
    const native = url.protocol === "acbone:" && !value.includes("#");
    const intent = platform === "android" && url.protocol === "intent:" && url.hash === acbIntent;
    if ((!native && !intent) || url.pathname !== acbQrPath ||
        value.slice(0, value.indexOf("?")) !== `${url.protocol}//${url.hostname}${acbQrPath}`) return false;

    const host = url.hostname.toLowerCase();
    const query = url.searchParams;
    if (expectedQrPayload !== undefined && query.get("qrCode") !== expectedQrPayload) return false;
    if (host === "casso") {
      // The authenticated Casso demo emits these fields on both mobile platforms.
      return ["redirectUrl", "timeStamp", "signature", "qrCode"].every((key) => query.getAll(key).length === 1) &&
        Boolean(query.get("redirectUrl")) && /^\d+$/.test(query.get("timeStamp") ?? "") &&
        /^[a-z0-9+/_=-]+$/i.test(query.get("signature") ?? "") && (query.get("qrCode") ?? "").startsWith("000201");
    }

    return host === "fute" && [...query].some(([key, parameter]) => key && parameter && !publicQueryFields.has(key.toLowerCase()));
  } catch {
    return false;
  }
}

const cassoPaymentRoutes = new Map([
  ["icb", { scheme: "vietinbankipay", target: "host.qrTransfer", package: "com.vietinbank.ipay", qrField: "qrContent", returnField: "callbackurl" }],
  ["mb", { scheme: "mbbank", target: "applink", package: "com.mbmobile", qrField: "qrContent", returnField: "callbackurl" }],
  ["ocb", { scheme: "https", target: "newomni.onelink.me/sMc7/transferapptoapp", package: "vn.com.ocb.awe", qrField: "qrvalue", returnField: "redirect_url" }],
  ["bidv", { scheme: "bidv.smartbanking.partner", target: "payment", package: "com.vnpay.bidv" }],
]);

export function isCassoPrefilledBankAppUrl(value: string, app: string, platform: VietQrAppPlatform, expectedQrPayload?: string) {
  if (app === "acb") return isAcbPaymentUri(value, platform, expectedQrPayload);

  const url = URL.parse(value);
  if (!url || /[\u0000-\u0020\u007f]/u.test(value)) return false;
  const route = cassoPaymentRoutes.get(app);
  if (!route) {
    return expectedQrPayload !== undefined && isNativeBankAppUrl(value) &&
      (platform === "android" || url.protocol !== "intent:") &&
      [...url.searchParams.values()].includes(expectedQrPayload);
  }

  const android = platform === "android";
  const prefix = `${android ? "intent" : route.scheme}://${route.target}?`;
  const fragment = android ? `#Intent;scheme=${route.scheme};package=${route.package};end` : "";
  if (!value.startsWith(prefix) || url.hash !== fragment) return false;

  const signedValue = (key: string) => (
    url.searchParams.getAll(key).length === 1 ? url.searchParams.get(key) ?? "" : ""
  );
  const base64 = /^[a-z0-9+/_=-]+$/i;
  if (!base64.test(signedValue("signature"))) return false;
  if (!route.qrField) {
    // BIDV receives an opaque signed payment envelope from Casso.
    return Boolean(signedValue("source")) && base64.test(signedValue("data"));
  }

  const qr = signedValue(route.qrField);
  return qr.startsWith("000201") && (expectedQrPayload === undefined || qr === expectedQrPayload) &&
    /^\d+$/.test(signedValue("timestamp")) && Boolean(signedValue(route.returnField));
}

export function isCassoLaunchBankAppUrl(value: string, platform: VietQrAppPlatform) {
  const url = URL.parse(value);
  if (!url || !isNativeBankAppUrl(value) || url.host || url.pathname || url.search) return false;
  if (url.protocol !== "intent:") return !url.hash;
  return platform === "android" && /^#Intent;scheme=[a-z][a-z0-9+.-]*;package=[a-z0-9_.]+;end$/i.test(url.hash);
}

export function isNativeBankAppUrl(value: string) {
  if (/[\u0000-\u001f\u007f]/u.test(value)) return false;
  if (value.includes(" ")) {
    const target = value.slice(0, value.indexOf("?")).toLowerCase();
    // Casso can include literal spaces in the signed VietQR payload when the transfer note contains spaces.
    if ((target !== `acbone://casso${acbQrPath}` && target !== `intent://casso${acbQrPath}`) ||
        value.replace(/([?&]qrCode=)[^&#]*/u, "$1").includes(" ")) return false;
  }
  const scheme = value.match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1].toLowerCase();
  const nonBankScheme = /^(?:https?|ftp|file|data|javascript|blob|about|view-source|chrome(?:-extension)?|mailto|tel|sms|market|itms-apps|filesystem)$/i;
  if (!scheme || nonBankScheme.test(scheme)) return false;

  if (scheme === "intent") {
    const intent = value.match(/#Intent;(?:[^;]+;)*scheme=([a-z][a-z0-9+.-]*);/i);
    return Boolean(intent && !nonBankScheme.test(intent[1]) && intent[1] !== "intent" &&
      /;end$/i.test(value) && !/browser_fallback_url/i.test(value));
  }

  return true;
}
