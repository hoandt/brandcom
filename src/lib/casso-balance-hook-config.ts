type Env = Record<string, string | undefined>;

export type BalanceHookAccount = { accountId: string; accountNumber: string };
export type BalanceHookConnection = { accountId: string; accountNumbers: string[] };

export const balanceHookAccountNumber = /^[A-Za-z0-9][A-Za-z0-9.-]{0,79}$/;

function hasDedicatedDirectory(env: Env) {
  return Boolean(env.CASSO_BALANCE_HOOK_ACCOUNTS_ID?.trim() || env.CASSO_BALANCE_HOOK_ACCOUNTS?.trim());
}

export function usesSharedBalanceHookDirectory(env: Env) {
  return !hasDedicatedDirectory(env) &&
    env.CASSO_ACCOUNTS !== undefined &&
    !env.CASSO_ACCOUNTS.trim().startsWith("[") &&
    !env.CASSO_ACCOUNTS_ID?.trim().startsWith("[") &&
    Boolean(env.CASSO_ACCOUNTS.trim() || env.CASSO_ACCOUNTS_ID?.trim());
}

export function readBalanceHookDirectory(env: Env = process.env) {
  const dedicated = hasDedicatedDirectory(env);
  const shared = usesSharedBalanceHookDirectory(env);
  const accountNumbers = dedicated ? env.CASSO_BALANCE_HOOK_ACCOUNTS : shared ? env.CASSO_ACCOUNTS : undefined;
  const accountIds = dedicated ? env.CASSO_BALANCE_HOOK_ACCOUNTS_ID : shared ? env.CASSO_ACCOUNTS_ID : undefined;
  const numbers = accountNumbers?.split(",").map((value) => value.trim()) ?? [];
  const ids = accountIds?.split(",").map((value) => value.trim()) ?? [];
  const accounts: BalanceHookAccount[] = [];
  const connections = new Map<string, BalanceHookConnection>();
  const pairs = new Set<string>();
  let invalidEntry = false;

  for (let index = 0; index < Math.min(numbers.length, ids.length); index++) {
    const accountId = ids[index];
    const accountNumber = numbers[index];
    if (!accountId) continue;
    if (!/^acct_[A-Za-z0-9_-]{1,123}$/.test(accountId) || (accountNumber && !balanceHookAccountNumber.test(accountNumber))) {
      invalidEntry = true;
      continue;
    }
    const pair = `${accountId}:${accountNumber}`;
    if (pairs.has(pair)) continue;
    pairs.add(pair);
    accounts.push({ accountId, accountNumber });
    const connection = connections.get(accountId) ?? { accountId, accountNumbers: [] };
    if (accountNumber) connection.accountNumbers.push(accountNumber);
    connections.set(accountId, connection);
  }

  const configurationError = numbers.length !== ids.length
    ? "CASSO_ACCOUNTS và CASSO_ACCOUNTS_ID phải có cùng số phần tử"
    : invalidEntry ? "Cấu hình Balance Hook có số tài khoản hoặc mã kết nối không hợp lệ" : null;

  return { accounts, connections: [...connections.values()], configurationError };
}
