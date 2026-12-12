import "server-only";

import { z } from "zod";
import { getCassoVietQrApps, isCassoVietQrConfigured } from "@/lib/casso-vietqr.server";
import { storefrontCache } from "@/lib/storefront-cache";
import { vietQrAppId, type VietQrAppPlatform, type VietQrBankApp } from "@/lib/vietqr-bank-apps";
import { offlineVietQrApps } from "@/lib/vietqr-offline-directory";

const directorySchema = z.object({
  apps: z.array(z.object({
    appId: vietQrAppId,
    appName: z.string().trim().min(1),
    bankName: z.string().trim(),
    appLogo: z.string().url().refine((url) => url.startsWith("https://")).catch(""),
  })),
});

function publicDirectory(platform: VietQrAppPlatform) {
  return storefrontCache(`vietqr-app-directory:${platform}`, 300, async () => {
    const response = await fetch(`https://api.vietqr.io/v2/${platform}-app-deeplinks`, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok) throw new Error("VietQR bank directory unavailable");

    const { apps } = directorySchema.parse(await response.json());
    return [...new Map(apps.map((app) => [app.appId, app])).values()];
  });
}

export async function getVietQrCheckoutApps(platform: VietQrAppPlatform): Promise<VietQrBankApp[]> {
  const [directory, casso] = await Promise.allSettled([
    publicDirectory(platform),
    isCassoVietQrConfigured() ? getCassoVietQrApps(platform) : Promise.resolve([]),
  ]);
  const cassoApps = casso.status === "fulfilled" ? casso.value : [];
  const cassoById = new Map(cassoApps.map((app) => [app.app, app]));
  const offlineById = new Map(offlineVietQrApps.map((app) => [app.appId, app]));

  const entries = directory.status === "fulfilled" ? directory.value : [];
  const apps: VietQrBankApp[] = entries.map((entry) => {
    const cassoApp = cassoById.get(entry.appId);
    cassoById.delete(entry.appId);
    const offline = offlineById.get(entry.appId);
    offlineById.delete(entry.appId);

    return {
      appId: entry.appId,
      name: entry.appName,
      bankName: entry.bankName,
      shortName: offline?.shortName ?? entry.appId.toUpperCase(),
      logoUrl: entry.appLogo || offline?.logoUrl || cassoApp?.appLogo || "",
      bankNo: offline?.bankNo,
      bankCode: offline?.bankCode,
      type: cassoApp?.autofill === 1 ? 1 : 2,
    };
  });

  for (const app of cassoById.values()) {
    const offline = offlineById.get(app.app);
    offlineById.delete(app.app);
    apps.push({
      appId: app.app,
      name: app.appName,
      bankName: app.fiName,
      shortName: offline?.shortName ?? app.app.toUpperCase(),
      logoUrl: app.appLogo,
      bankNo: offline?.bankNo,
      bankCode: offline?.bankCode,
      type: app.autofill === 1 ? 1 : 2,
    });
  }
  apps.push(...offlineById.values());
  return apps;
}
