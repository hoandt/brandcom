import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { parseBalanceHookWebhook } from "../src/lib/casso-balance-webhook";
import { getCheckoutVietQrReference } from "../src/lib/checkout-vietqr-reference";

const databaseUrl = process.env.CASSO_BALANCE_HOOK_TEST_DATABASE_URL;

test("persists each event once and advances only the account with the newest balance", { skip: !databaseUrl }, async (t) => {
  process.env.DATABASE_URL = databaseUrl;
  const accountId = `acct_${randomUUID()}`;
  const grantId = `pg_${randomUUID()}`;
  const accountNumber = "0001234";
  process.env.CASSO_BALANCE_HOOK_ACCOUNTS_ID = accountId;
  process.env.CASSO_BALANCE_HOOK_ACCOUNTS = accountNumber;
  const { prisma } = await import("../src/lib/prisma");
  const { recordBalanceHookWebhook } = await import("../src/lib/casso-balance-hook-db");
  t.after(async () => {
    await prisma.cassoWebhookLog.deleteMany({ where: { grantId } });
    await prisma.cassoBalanceEvent.deleteMany({ where: { accountId } });
    await prisma.cassoBalanceAccount.deleteMany({ where: { accountId } });
    await prisma.cassoBalanceConnection.deleteMany({ where: { accountId } });
    await prisma.$disconnect();
  });
  await prisma.cassoBalanceConnection.create({ data: { accountId, grantId, status: "ACTIVE" } });

  function deliver(id: string, transactionDateTime: string, runningBalance: number | null, arrival: number, number = accountNumber) {
    const raw = JSON.stringify({
      environment: "test", webhookType: "TRANSACTIONS", webhookCode: "DEFAULT_UPDATE", grantId,
      error: null, transaction: {
        id, transactionDate: "2026-12-14", transactionDateTime, accountNumber: number, currency: "VND",
        amount: 100, description: "Test", runningBalance,
      },
    });
    const webhook = parseBalanceHookWebhook(raw, "TRANSACTIONS");
    assert.ok(webhook && webhook.test !== true);
    return recordBalanceHookWebhook(webhook, raw, new Date(Date.UTC(2026, 11, 14, 8, 0, arrival)));
  }
  const key = { accountId_accountNumber: { accountId, accountNumber } };
  const latest = "2026-12-14T08:00:00Z";
  const [first, repeat] = await Promise.all([
    deliver("tx-latest", latest, 300, 1),
    deliver("tx-latest", latest, 300, 2),
  ]);
  assert.equal([first, repeat].filter(Boolean).length, 1);
  await deliver("tx-late", "2026-12-14T14:45:00+07:00", 150, 3);
  assert.equal((await prisma.cassoBalanceAccount.findUniqueOrThrow({ where: key })).balance?.toString(), "300");
  await deliver("tx-tied", "2026-12-14T15:00:00+07:00", 400, 4);
  await deliver("tx-null", "2026-12-14T08:30:00Z", null, 5);
  await deliver("tx-other-account", "2026-12-14T08:45:00Z", 800, 6, "0004321");
  assert.equal(await prisma.cassoBalanceEvent.count({ where: { grantId } }), 5);
  assert.equal((await prisma.cassoBalanceAccount.findUniqueOrThrow({ where: key })).balance?.toString(), "400");
  assert.equal((await prisma.cassoBalanceAccount.findUniqueOrThrow({
    where: { accountId_accountNumber: { accountId, accountNumber: "0004321" } },
  })).balance?.toString(), "800");
  assert.equal(await prisma.cassoWebhookLog.count({ where: { grantId, statusCode: 200 } }), 6);

  const raw = JSON.stringify({ webhookType: "GRANT", webhookCode: "GRANT_PAUSED", grantId, error: null });
  const grantWebhook = parseBalanceHookWebhook(raw, "GRANT");
  assert.ok(grantWebhook && grantWebhook.test !== true);
  await recordBalanceHookWebhook(grantWebhook, raw, new Date());
  assert.equal((await prisma.cassoBalanceConnection.findUniqueOrThrow({ where: { accountId } })).status, "PAUSED");
});

test("keeps sandbox transfers pending and checks that Casso's ACB Biz transfer reached ACB", { skip: !databaseUrl }, async (t) => {
  process.env.DATABASE_URL = databaseUrl;
  const suffix = randomUUID();
  const accountId = `acct_${suffix}`;
  const grantId = `pg_${suffix}`;
  const orderId = `order_${suffix}`;
  const accountNumber = "8600014479";
  const amount = 2_500_000;
  const transferContent = getCheckoutVietQrReference(orderId);
  process.env.CASSO_BALANCE_HOOK_ACCOUNTS_ID = accountId;
  process.env.CASSO_BALANCE_HOOK_ACCOUNTS = accountNumber;
  const { prisma } = await import("../src/lib/prisma");
  const { recordBalanceHookWebhook } = await import("../src/lib/casso-balance-hook-db");
  const { onBalanceChanged, reconcileCassoOrderPayment } = await import("../src/lib/casso-order-reconciliation");

  t.after(async () => {
    await prisma.$transaction([
      prisma.vietQrPaymentReceipt.deleteMany({ where: { orderId } }),
      prisma.vietQrCallbackLog.deleteMany({ where: { orderId } }),
      prisma.order.deleteMany({ where: { id: orderId } }),
      prisma.cassoWebhookLog.deleteMany({ where: { grantId } }),
      prisma.cassoBalanceEvent.deleteMany({ where: { accountId } }),
      prisma.cassoBalanceAccount.deleteMany({ where: { accountId } }),
      prisma.cassoBalanceConnection.deleteMany({ where: { accountId } }),
    ]);
    await prisma.$disconnect();
  });
  await prisma.cassoBalanceConnection.create({ data: { accountId, grantId, status: "ACTIVE" } });

  const vietQrPayment = { bankBin: "970416", accountNumber, accountName: "DEMO COMPANY", transferContent };
  const order = await prisma.order.create({ data: {
    id: orderId, orderNumber: orderId, customerName: "Demo Customer", customerPhone: "0900000000",
    address: "Demo address", subtotal: amount, shippingFee: 0, totalAmount: amount,
    paymentMethod: "VIETQR", paymentStatus: "PENDING", orderStatus: "PROCESSING", vietQrPayment,
  } });

  function deliver(environment: "sandbox" | "production") {
    const raw = JSON.stringify({
      environment, webhookType: "TRANSACTIONS", webhookCode: "DEFAULT_UPDATE", grantId, error: null,
      transaction: {
        id: `txn_${environment}`, transactionDate: "2026-12-14", transactionDateTime: "2026-12-14T16:49:00+07:00",
        amount, description: `CTY CP AN PHAT DEMO THANH TOAN ${transferContent}`, accountNumber,
        counterAccountNumber: "0071001234567", fiName: "ACB Biz Official", currency: "VND",
      },
    });
    const payload = parseBalanceHookWebhook(raw, "TRANSACTIONS");
    assert.ok(payload && payload.test !== true);
    return recordBalanceHookWebhook(payload, raw, new Date());
  }

  const sandbox = await deliver("sandbox");
  assert.ok(sandbox);
  assert.equal(JSON.parse(sandbox.rawJson).transaction.counterAccountNumber, "0071001234567");
  await onBalanceChanged(sandbox);
  assert.equal(await reconcileCassoOrderPayment(order), null);

  const otherBankOrder = await prisma.order.update({
    where: { id: orderId }, data: { vietQrPayment: { ...vietQrPayment, bankBin: "970436" } },
  });
  const live = await deliver("production");
  assert.ok(live);
  await onBalanceChanged(live);
  assert.equal(await reconcileCassoOrderPayment(otherBankOrder), null);
  assert.equal(await prisma.vietQrPaymentReceipt.count({ where: { orderId } }), 0);

  const acbOrder = await prisma.order.update({ where: { id: orderId }, data: { vietQrPayment } });
  const reconciled = await reconcileCassoOrderPayment(acbOrder);
  assert.equal(reconciled?.paidOrder.paymentStatus, "PAID");
  assert.equal(await prisma.vietQrPaymentReceipt.count({ where: { orderId } }), 1);
});
