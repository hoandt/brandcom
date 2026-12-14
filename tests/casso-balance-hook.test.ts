import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { createCassoBalanceHookClient } from "../src/lib/casso-balance-hook-client";
import { readBalanceHookDirectory } from "../src/lib/casso-balance-hook-config";
import { parseBalanceHookWebhook, verifyBalanceHookSignature } from "../src/lib/casso-balance-webhook";
import { configuredCassoConnections } from "../src/lib/casso-transactions-config";

test("maps every account by position, gathers distinct grants and preserves blank and zero-leading numbers", () => {
  const env = {
    CASSO_ACCOUNTS: " 001234, 002345, 002345, 003456, , , 009999",
    CASSO_ACCOUNTS_ID: "acct_a, acct_a, acct_a, acct_b, acct_c, ",
  };
  const directory = readBalanceHookDirectory(env);
  assert.deepEqual(directory.accounts, [
    { accountId: "acct_a", accountNumber: "001234" },
    { accountId: "acct_a", accountNumber: "002345" },
    { accountId: "acct_b", accountNumber: "003456" },
    { accountId: "acct_c", accountNumber: "" },
  ]);
  assert.deepEqual(directory.connections, [
    { accountId: "acct_a", accountNumbers: ["001234", "002345"] },
    { accountId: "acct_b", accountNumbers: ["003456"] },
    { accountId: "acct_c", accountNumbers: [] },
  ]);
  assert.equal(directory.configurationError, "CASSO_ACCOUNTS và CASSO_ACCOUNTS_ID phải có cùng số phần tử");
  assert.deepEqual(configuredCassoConnections(env), []);
  assert.deepEqual(readBalanceHookDirectory({ CASSO_ACCOUNTS_ID: "acct_statements" }).connections, []);
  assert.deepEqual(
    configuredCassoConnections({ ...env, CASSO_TRANSACTIONS_ACCOUNTS_ID: "acct_statements" }).map(({ id }) => id),
    ["acct_statements"],
  );
});

test("verifies exact raw UTF-8 bytes, the endpoint secret and a five-minute timestamp window", () => {
  const now = Date.parse("2026-12-14T05:00:00Z");
  const secret = "whsec_transactions_fixture";
  const raw = Buffer.from('{ "Nội dung": "Đã nhận" }\n');
  const sign = (timestamp: number, body: Buffer, key = secret) => new Headers({
    "x-cas-timestamp": String(timestamp),
    "x-cas-signature": createHmac("sha512", key).update(`${timestamp}.`).update(body).digest("hex"),
  });
  assert.equal(verifyBalanceHookSignature(raw, sign(now, raw), secret, now), "VERIFIED");
  assert.equal(verifyBalanceHookSignature(raw, sign(now, raw), "whsec_grant_fixture", now), "INVALID_SIGNATURE");
  assert.equal(verifyBalanceHookSignature(raw, sign(now, raw.subarray(0, -1)), secret, now), "INVALID_SIGNATURE");
  assert.equal(verifyBalanceHookSignature(raw, sign(now - 300_001, raw), secret, now), "INVALID_TIMESTAMP");
  assert.equal(verifyBalanceHookSignature(raw, sign(now + 300_001, raw), secret, now), "INVALID_TIMESTAMP");
  assert.equal(verifyBalanceHookSignature(raw, sign(now + 300_000, raw), secret, now), "VERIFIED");
  assert.equal(verifyBalanceHookSignature(raw, sign(Math.floor(now / 1000), raw), secret, now), "INVALID_TIMESTAMP");
});

test("validates the route, signed amount and account string and parses the offset", () => {
  const body = {
    environment: "prod", webhookType: "TRANSACTIONS", webhookCode: "DEFAULT_UPDATE", error: null, grantId: "pg_a",
    transaction: {
      id: "tx1", transactionDate: "2026-12-14", transactionDateTime: "2026-12-14T09:30:00+07:00",
      accountNumber: "00123", description: "Nội dung", runningBalance: null, amount: -1000, currency: "VND",
    },
  };
  const payload = parseBalanceHookWebhook(JSON.stringify(body), "TRANSACTIONS");
  assert.ok(payload?.webhookType === "TRANSACTIONS" && payload.test !== true);
  assert.equal(payload.transaction.accountNumber, "00123");
  assert.equal(payload.transaction.amount, -1000);
  assert.equal(payload.transaction.transactionDateTime.toISOString(), "2026-12-14T02:30:00.000Z");
  assert.equal(parseBalanceHookWebhook(JSON.stringify(body), "GRANT"), null);
  assert.equal(parseBalanceHookWebhook(JSON.stringify({ ...body, transaction: { ...body.transaction, accountNumber: 123 } }), "TRANSACTIONS"), null);
  assert.equal(parseBalanceHookWebhook(JSON.stringify({ ...body, transaction: { ...body.transaction, transactionDateTime: "2026-12-14T09:30:00" } }), "TRANSACTIONS"), null);
  assert.equal(parseBalanceHookWebhook(JSON.stringify({ ...body, transaction: { ...body.transaction, transactionDateTime: "2026-12-14T09:30:00+99:00" } }), "TRANSACTIONS"), null);
});

test("accepts the portal's TEST message for the correct endpoint without a transaction", () => {
  const sample = {
    environment: "test", webhookType: "TRANSACTIONS", webhookCode: "TEST", grantId: "pg_test", error: null, test: true,
  };
  const raw = JSON.stringify(sample);
  assert.deepEqual(parseBalanceHookWebhook(raw, "TRANSACTIONS"), sample);
  assert.equal(parseBalanceHookWebhook(raw, "GRANT"), null);
  assert.equal(parseBalanceHookWebhook(JSON.stringify({ ...sample, test: false }), "TRANSACTIONS"), null);
  assert.equal(parseBalanceHookWebhook(JSON.stringify({ ...sample, environment: "prod" }), "TRANSACTIONS"), null);

  const grantTest = { ...sample, webhookType: "GRANT" };
  assert.deepEqual(parseBalanceHookWebhook(JSON.stringify(grantTest), "GRANT"), grantTest);
  assert.equal(parseBalanceHookWebhook(JSON.stringify({ ...grantTest, test: false }), "GRANT"), null);
});

test("accepts the Casso ACB Biz sandbox payload with a fresh signature", () => {
  const raw = Buffer.from(JSON.stringify({
    environment: "sandbox",
    webhookType: "TRANSACTIONS",
    webhookCode: "DEFAULT_UPDATE",
    error: null,
    grantId: "pg_47c883eea1b2c3d4e5f6",
    transaction: {
      id: "txn_mock_1000",
      transactionCode: "FT2627000000",
      reference: "FT26286WL0MW",
      transactionDate: "2026-12-14",
      transactionDateTime: "2026-12-14T16:49:00+07:00",
      bookingDate: "2026-12-14",
      amount: 2_500_000,
      description: "CTY CP AN PHAT DEMO THANH TOAN DH1024",
      runningBalance: 1_287_000_000,
      accountNumber: "8600014479",
      counterAccountNumber: "0071001234567",
      counterAccountName: "CTY CP AN PHAT DEMO",
      paymentChannel: null,
      fiName: "ACB Biz Official",
      fiServiceName: "ACB Biz Official",
      currency: "VND",
    },
  }, null, 2));
  const timestamp = 1_797_241_763_250;
  const secret = "whsec_sandbox_fixture";
  const headers = new Headers({
    "x-cas-timestamp": String(timestamp),
    "x-cas-signature": createHmac("sha512", secret).update(`${timestamp}.`).update(raw).digest("hex"),
  });
  assert.equal(verifyBalanceHookSignature(raw, headers, secret, timestamp), "VERIFIED");
  const payload = parseBalanceHookWebhook(raw.toString("utf8"), "TRANSACTIONS");
  assert.ok(payload?.webhookType === "TRANSACTIONS" && payload.test !== true);
  assert.equal(payload.environment, "sandbox");
  assert.equal(payload.transaction.fiName, "ACB Biz Official");
  assert.equal(payload.transaction.accountNumber, "8600014479");
  assert.equal(payload.transaction.amount, 2_500_000);
  assert.equal(payload.transaction.transactionDateTime.toISOString(), "2026-12-14T09:49:00.000Z");
  assert.equal(payload.transaction.description, "CTY CP AN PHAT DEMO THANH TOAN DH1024");
});

test("uses one cached JWT, renews it on 401 and claims in batches of ten unique connections", async () => {
  const accountIds = Array.from({ length: 11 }, (_, i) => `acct_${i}`);
  let tokens = 0;
  const batches: string[][] = [];
  const client = createCassoBalanceHookClient({
    CASSO_APP_ID: "fixture-app",
    CASSO_APP_SECRET: "fixture-secret",
  }, async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://openapi.casso.vn");
    if (url.pathname === "/oauth/token") {
      tokens++;
      return Response.json({ access_token: `jwt-${tokens}`, expires_in: 900 });
    }
    assert.equal(url.pathname, "/balance-hook/v1/grant/claim");
    const { account_ids } = JSON.parse(String(init?.body));
    batches.push(account_ids);
    const auth = new Headers(init?.headers).get("Authorization");
    if (auth === "Bearer jwt-1") return new Response(null, { status: 401 });
    assert.equal(auth, "Bearer jwt-2");
    return Response.json({
      results: account_ids.map((account_id: string) => account_id === "acct_10"
        ? { account_id, ok: false, error: "NOT_FOUND" }
        : { account_id, ok: true, grant_id: `pg_${account_id}`, access_token: `pt_${account_id}` }),
    });
  });
  assert.deepEqual(await Promise.all([client.getAccessToken(), client.getAccessToken()]), ["jwt-1", "jwt-1"]);
  const results = await client.claim([...accountIds, "acct_0"]);
  assert.deepEqual(batches.map((batch) => batch.length), [10, 10, 1]);
  assert.equal(tokens, 2);
  assert.equal(results.filter(({ ok }) => ok).length, 10);
  const failure = results.find(({ ok }) => !ok);
  assert.equal(failure?.ok, false);
  if (failure?.ok === false) {
    assert.equal(failure.error.code, "NOT_FOUND");
    assert.match(failure.error.message, /Không tìm thấy kết nối acct_10/);
  }
});

test("honors the provider backoff and sanitizes per-connection error messages", async () => {
  let calls = 0;
  const client = createCassoBalanceHookClient({
    CASSO_APP_ID: "fixture-app",
    CASSO_APP_SECRET: "fixture-secret",
  }, async (input) => {
    calls++;
    if (new URL(String(input)).pathname === "/oauth/token") {
      return Response.json({ access_token: "jwt-fixture", expires_in: 900 });
    }
    if (calls === 2) return Response.json({
      results: [{ account_id: "acct_a", ok: false, error: { errorCode: "BANK_ERROR", errorMessage: "Lỗi ngân hàng pt_fixture fixture-secret" } }],
    });
    return Response.json({ error: { errorCode: "RATE_LIMIT" } }, { status: 429, headers: { "Retry-After": "75" } });
  });
  const [bankError] = await client.claim(["acct_a"]);
  assert.equal(!bankError.ok && bankError.error.message, "Lỗi ngân hàng [ẩn] [ẩn]");
  const [rateError] = await client.claim(["acct_a"]);
  assert.equal(!rateError.ok && rateError.error.retryAfter, 75);
  const [blocked] = await client.claim(["acct_a"]);
  assert.equal(!blocked.ok && blocked.error.code, "RATE_LIMIT");
  assert.equal(calls, 3);
});
