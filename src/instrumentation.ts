export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { readBalanceHookDirectory } = await import("@/lib/casso-balance-hook-config");
    const directory = readBalanceHookDirectory();
    if (directory.connections.length || directory.configurationError ||
        process.env.CASSO_WEBHOOK_SECRET_TRANSACTIONS || process.env.CASSO_WEBHOOK_SECRET_GRANT) {
      const { initializeBalanceHook } = await import("@/lib/casso-balance-hook-db");
      void initializeBalanceHook();
    }
  }
}
