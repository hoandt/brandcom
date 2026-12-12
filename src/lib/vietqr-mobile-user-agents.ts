import type { VietQrAppPlatform } from "@/lib/vietqr-bank-apps";

export const vietQrMobileUserAgents: Record<VietQrAppPlatform, string> = {
  ios: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
  android: "Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 Chrome/135.0.0.0 Mobile Safari/537.36",
};
