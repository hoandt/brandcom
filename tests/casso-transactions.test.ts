import assert from "node:assert/strict";
import { test } from "node:test";
import { CassoTransactionsError, createCassoTransactionsClient } from "../src/lib/casso-transactions-client";
import { configuredCassoConnections } from "../src/lib/casso-transactions-config";
import { readCassoStatement } from "../src/lib/casso-statement-data";
import { cassoDateLimits } from "../src/lib/casso-transactions";

test("loads each configured connection and retains every account number as a string", () => {
  const directory = configuredCassoConnections({
    CASSO_ACCOUNTS_ID: '["connection-a", "connection-b"]',
    CASSO_ACCOUNTS: JSON.stringify([
      { connectionId: "connection-a", accounts: ["0000123", "0000456"] },
      { account_id: "connection-a", accountNumber: "0000789" },
      { account_id: "connection-b", account_numbers: ["0098765"] },
    ]),
  });
  assert.deepEqual(directory.map(({ id, accounts }) => [id, accounts.map(({ accountNumber }) => accountNumber)]), [
    ["connection-a", ["0000123", "0000456", "0000789"]],
    ["connection-b", ["0098765"]],
  ]);
});

test("normalizes every account and produces stable fingerprints for overlapping statements", () => {
  const statement = readCassoStatement({
    accounts: [{ accountNumber: "0000456", currency: "VND" }, { accountNumber: "0000789" }],
    transactions: [
      { accountNumber: "0000123", transactionId: "id-used-by-both-accounts", amount: 15, transactionDateTime: "2026-12-07 10:15:00" },
      { account: { accountNumber: "0000456" }, transactionId: "id-used-by-both-accounts", amount: 25 },
      { description: "Unassigned transaction", amount: 35 },
    ],
  });
  assert.deepEqual(statement.accounts.map(({ accountNumber }) => accountNumber).sort(), ["0000123", "0000456", "0000789"]);
  assert.deepEqual(statement.transactions.map(({ accountNumber }) => accountNumber), ["0000123", "0000456", null]);
  assert.equal(statement.transactions[0].bookedAt, "2026-12-07T03:15:00.000Z");
  assert.equal(statement.transactions[1].amount, "25");
  assert.equal(statement.transactions[1].currency, "VND");
  assert.equal(statement.transactions[0].fingerprint, statement.transactions[1].fingerprint);
  const reordered = readCassoStatement({ transactions: [{ amount: 35, description: "Unassigned transaction" }] });
  assert.equal(reordered.transactions[0].fingerprint, statement.transactions[2].fingerprint);
});

test("uses the matching connection grant, caches authentication, and never retries a metered call", async () => {
  const calls: string[] = [];
  const client = createCassoTransactionsClient({ appId: "test-only", appSecret: "test-only" }, async (input, init) => {
    const url = new URL(input.toString());
    assert.equal(url.origin, "https://openapi.casso.vn");
    calls.push(url.pathname);
    assert.equal(init?.redirect, "error");
    if (url.pathname === "/oauth/token") return Response.json({ access_token: "test-jwt", expires_in: 900 });
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Authorization"), "Bearer test-jwt");
    if (url.pathname === "/transactions/v1/grant/claim") {
      assert.deepEqual(JSON.parse(String(init?.body)), { account_ids: ["connection-b"] });
      return Response.json({ results: [
        { account_id: "connection-a", ok: true, access_token: "test-token-a" },
        { account_id: "connection-b", ok: true, access_token: "test-token-b" },
      ] });
    }
    assert.equal(url.pathname, "/transactions/v1/transactions");
    assert.equal(headers.get("x-cas-authorization"), "test-token-b");
    assert.equal(url.search, "?fromDate=2026-12-07&toDate=2026-12-12");
    if (calls.length === 3) return Response.json({ transactions: [] });
    return new Response(null, { status: 429, headers: { "Retry-After": "70" } });
  });

  assert.equal((await client.fetchStatement("connection-b", "2026-12-07", "2026-12-12")).transactions.length, 0);
  await assert.rejects(client.fetchStatement("connection-b", "2026-12-07", "2026-12-12"),
    (error) => error instanceof CassoTransactionsError && error.code === "rateLimited" && error.retryAfter === 70);
  assert.deepEqual(calls, ["/oauth/token", "/transactions/v1/grant/claim", "/transactions/v1/transactions", "/transactions/v1/transactions"]);
});

test("uses the Vietnam calendar and handles a leap day in the 12-month window", () => {
  assert.deepEqual(cassoDateLimits(new Date("2024-02-28T19:00:00Z")), {
    today: "2024-02-29", earliest: "2023-02-28", lastWeek: "2024-02-23",
  });
});
