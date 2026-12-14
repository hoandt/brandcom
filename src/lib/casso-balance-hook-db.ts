import type { CassoBalanceConnectionStatus, Prisma } from "@/generated/prisma/client";
import { createCassoBalanceHookClient, redactBalanceHookError } from "@/lib/casso-balance-hook-client";
import { readBalanceHookDirectory } from "@/lib/casso-balance-hook-config";
import type { BalanceHookTransaction, BalanceHookWebhook } from "@/lib/casso-balance-webhook";
import { prisma } from "@/lib/prisma";
import { encryptSettingsSecret } from "@/lib/server-settings-secrets";

const retainedLogMs = 30 * 24 * 60 * 60 * 1000;
const logCleanupIntervalMs = 6 * 60 * 60 * 1000;
let nextLogCleanup = 0;

export async function pruneBalanceHookLogs() {
  const now = Date.now();
  if (nextLogCleanup > now) return;
  nextLogCleanup = now + logCleanupIntervalMs;
  try {
    await prisma.cassoWebhookLog.deleteMany({ where: { receivedAt: { lt: new Date(now - retainedLogMs) } } });
  } catch {
    nextLogCleanup = now + 60_000;
    console.error("[CASSO_BALANCE_HOOK] Không thể dọn nhật ký webhook");
  }
}

const protectedStatuses: CassoBalanceConnectionStatus[] = ["PAUSED", "REMOVED", "REJECTED"];

async function persistBalanceHookGrants() {
  const client = createCassoBalanceHookClient();
  const { configurationError } = readBalanceHookDirectory();
  if (configurationError) console.warn("[CASSO_BALANCE_HOOK]", configurationError);
  const connections = client.connections();
  if (!connections.length) return;

  const accounts = client.accounts().filter(({ accountNumber }) => accountNumber);
  await prisma.$transaction([
    prisma.cassoBalanceConnection.createMany({
      data: connections.map(({ accountId }) => ({ accountId })), skipDuplicates: true,
    }),
    prisma.cassoBalanceAccount.createMany({ data: accounts, skipDuplicates: true }),
  ]);

  const grants = await client.claim();
  for (const grant of grants) {
    const { accountId } = grant;
    if (!grant.ok) {
      await prisma.cassoBalanceConnection.updateMany({
        where: { accountId, status: { notIn: protectedStatuses } },
        data: { status: "ERROR", errorMessage: grant.error.message },
      });
      console.warn("[CASSO_BALANCE_HOOK] Không nhận được quyền kết nối", grant.error.code);
      continue;
    }
    try {
      const ptToken = encryptSettingsSecret(`casso-balance-hook:${accountId}`, grant.accessToken);
      await prisma.$transaction([
        prisma.cassoBalanceConnection.update({ where: { accountId }, data: { grantId: grant.grantId, ptToken } }),
        prisma.cassoBalanceConnection.updateMany({
          where: { accountId, status: { in: ["PENDING", "ERROR"] } },
          data: { status: "ACTIVE", errorMessage: null },
        }),
      ]);
    } catch {
      await prisma.cassoBalanceConnection.updateMany({
        where: { accountId, status: { notIn: protectedStatuses } },
        data: { status: "ERROR", errorMessage: "Không lưu được quyền Balance Hook. Kiểm tra AUTH_SECRET và mã kết nối." },
      });
      console.error("[CASSO_BALANCE_HOOK] Không lưu được quyền kết nối");
    }
  }
}

let startup: Promise<void> | undefined;

export function initializeBalanceHook() {
  if (!startup) {
    startup = persistBalanceHookGrants()
      .catch(() => { console.error("[CASSO_BALANCE_HOOK] Không thể khởi tạo Balance Hook. Kiểm tra kết nối và migration."); })
      .then(pruneBalanceHookLogs);
    setInterval(() => void pruneBalanceHookLogs(), logCleanupIntervalMs).unref();
  }
  return startup;
}

const grantStatuses: Record<string, CassoBalanceConnectionStatus> = {
  ERROR: "ERROR",
  GRANT_PAUSED: "PAUSED",
  GRANT_DELETED: "REMOVED",
  USER_PERMISSION_REVOKED: "REMOVED",
  DEFAULT_UPDATE: "ACTIVE",
  IDENTITY_VERIFIED: "ACTIVE",
  IDENTITY_REJECTED: "REJECTED",
};

async function saveBalanceEvent(tx: Prisma.TransactionClient, { grantId, environment, transaction }: BalanceHookTransaction, accountId: string, rawBody: string, receivedAt: Date) {
  const { id: transactionId, amount, description, runningBalance, accountNumber, currency, fiName, transactionDateTime } = transaction;
  const [event] = await tx.cassoBalanceEvent.createManyAndReturn({
    data: {
      accountId, grantId, transactionId, accountNumber, amount, currency, description, runningBalance,
      transactionDatetime: transactionDateTime, environment, bankName: fiName, rawJson: rawBody, receivedAt,
    },
    skipDuplicates: true,
  });
  if (!event) return null;

  await tx.cassoBalanceAccount.createMany({ data: { accountId, accountNumber }, skipDuplicates: true });
  if (runningBalance != null) {
    await tx.cassoBalanceAccount.updateMany({
      where: {
        accountId, accountNumber,
        OR: [
          { balanceAt: null },
          { balanceAt: { lt: transactionDateTime } },
          { balanceAt: transactionDateTime, balanceReceivedAt: { lte: receivedAt } },
        ],
      },
      data: { balance: runningBalance, balanceAt: transactionDateTime, balanceReceivedAt: receivedAt },
    });
  }
  return event;
}

export async function recordBalanceHookWebhook(payload: BalanceHookWebhook, rawBody: string, receivedAt: Date) {
  const { webhookType, webhookCode, grantId } = payload;
  const allowed = readBalanceHookDirectory().connections.map(({ accountId }) => accountId);
  return prisma.$transaction(async (tx) => {
    const connection = await tx.cassoBalanceConnection.findFirst({
      where: { grantId, accountId: { in: allowed } }, select: { accountId: true },
    });
    let event = null;
    if (connection && webhookType === "TRANSACTIONS") {
      event = await saveBalanceEvent(tx, payload, connection.accountId, rawBody, receivedAt);
    } else if (connection && webhookType === "GRANT") {
      const status = Object.hasOwn(grantStatuses, webhookCode) ? grantStatuses[webhookCode] : undefined;
      if (status) {
        const message = status === "ERROR" && payload.error?.errorMessage
          ? redactBalanceHookError(payload.error.errorMessage, [
            process.env.CASSO_APP_SECRET ?? "", process.env.CASSO_BALANCE_HOOK_APP_SECRET ?? "",
            process.env.CASSO_WEBHOOK_SECRET_TRANSACTIONS ?? "", process.env.CASSO_WEBHOOK_SECRET_GRANT ?? "",
          ]) : null;
        await tx.cassoBalanceConnection.updateMany({
          where: { accountId: connection.accountId, grantId },
          data: { status, errorMessage: message },
        });
      }
    }
    await tx.cassoWebhookLog.create({
      data: { type: webhookType, code: webhookCode, grantId, signatureOk: true, statusCode: 200, rawBody, receivedAt },
    });
    return event;
  }, { maxWait: 1_000, timeout: 2_500 });
}
