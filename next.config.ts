import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  /* config options here */
  devIndicators: false,
  async redirects() {
    return [
      { source: "/:locale(vi|en|th)/admin/orders/reconciliation", destination: "/:locale/admin/finance/reconciliation", permanent: false },
      { source: "/:locale(vi|en|th)/admin/casso-transactions", destination: "/:locale/admin/finance/casso-transactions", permanent: false },
      { source: "/:locale(vi|en|th)/admin/finance", destination: "/:locale/admin/finance/casso-transactions", permanent: false },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "placehold.co",
      },
      {
        protocol: "https",
        hostname: "via.placeholder.com",
      },
      {
        protocol: "https",
        hostname: "cdn.dashgo.vn",
      },
      {
        protocol: "https",
        hostname: "**.susercontent.com",
      },
      {
        protocol: "https",
        hostname: "cf.shopee.vn",
      }
    ],
  },
};

export default withNextIntl(nextConfig);
