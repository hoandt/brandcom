import appRegistry from "@/lib/vietqr-offline-apps.json";
import bankDirectory from "@/lib/vietqr-bank-directory.json";
import type { VietQrBankApp } from "@/lib/vietqr-bank-apps";

const banksByCode = new Map(bankDirectory.map((bank) => [bank.code, bank]));

export const offlineVietQrApps: VietQrBankApp[] = appRegistry.map((app) => {
  const bank = banksByCode.get(app.code);
  return {
    appId: app.appId,
    bankNo: bank?.bin,
    bankCode: app.code,
    name: app.name,
    shortName: bank?.shortName ?? app.name,
    bankName: bank?.name ?? app.name,
    logoUrl: bank?.logo ?? "",
    type: 2,
  };
});
