import { createHmac, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import dotenv from "dotenv";
import pg from "pg";

dotenv.config({ path: [".env.local", ".env"], quiet: true });

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:3000/api/casso/webhooks/transactions" },
    grant: { type: "string" },
    account: { type: "string" },
    amount: { type: "string", default: "1000" },
    "bad-signature": { type: "boolean" },
    repeat: { type: "string" },
  },
});

async function send() {
  const secret = process.env.CASSO_WEBHOOK_SECRET_TRANSACTIONS?.trim();
  if (!secret) throw new Error("Thiếu CASSO_WEBHOOK_SECRET_TRANSACTIONS");
  const amount = Number(values.amount);
  if (!Number.isSafeInteger(amount) || amount === 0) throw new Error("--amount phải là số tiền VND nguyên khác 0");
  const url = URL.parse(values.url);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("--url không hợp lệ");
  if (url.pathname === "/") url.pathname = "/api/casso/webhooks/transactions";

  let grantId = values.grant;
  let accountNumber = values.account;
  let balance = 0;
  let original;
  if (process.env.DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3_000 });
    try {
      if (!grantId) {
        const { rows } = await pool.query(
          "SELECT grant_id FROM casso_connections WHERE grant_id IS NOT NULL ORDER BY account_id LIMIT 1",
        );
        grantId = rows[0]?.grant_id;
      }
      if (grantId && values.repeat) {
        const { rows } = await pool.query(
          "SELECT raw_json FROM casso_balance_events WHERE grant_id = $1 AND transaction_id = $2",
          [grantId, values.repeat],
        );
        original = rows[0]?.raw_json;
      } else if (grantId) {
        const { rows } = await pool.query(
          `SELECT account_number, balance FROM casso_accounts
           JOIN casso_connections USING (account_id)
           WHERE grant_id = $1 AND ($2::text IS NULL OR account_number = $2)
           ORDER BY account_number LIMIT 1`,
          [grantId, accountNumber ?? null],
        );
        accountNumber ??= rows[0]?.account_number;
        balance = Number(rows[0]?.balance ?? 0);
      }
    } catch (error) {
      if (error.code !== "42P01") throw new Error("Không đọc được cơ sở dữ liệu thử nghiệm");
    } finally {
      await pool.end();
    }
  }
  if (!grantId) {
    console.warn("Chưa có kết nối: webhook sẽ được nhận (200) nhưng chỉ ghi log, số dư không đổi");
    grantId = "pg_test_unconfigured";
  }
  if (!accountNumber && !original) {
    console.warn("Kết nối chưa có số tài khoản, dùng số thử 0000000000");
    accountNumber = "0000000000";
  }
  if (original && JSON.parse(original).environment !== "test") {
    throw new Error("--repeat chỉ gửi lại webhook thử nghiệm");
  }

  const timestamp = String(Date.now());
  const transactionId = values.repeat ?? `test-${randomUUID()}`;
  const transactionDateTime = new Date(Number(timestamp)).toISOString();
  const raw = original ?? JSON.stringify({
    environment: "test",
    webhookType: "TRANSACTIONS",
    webhookCode: "DEFAULT_UPDATE",
    error: null,
    grantId,
    transaction: {
      id: transactionId,
      accountNumber,
      amount,
      description: "Biến động số dư thử nghiệm",
      runningBalance: values.repeat ? null : balance + amount,
      currency: "VND",
      transactionDate: new Date(Number(timestamp) + 7 * 60 * 60 * 1000).toISOString().slice(0, 10),
      transactionDateTime,
    },
  });
  const signature = values["bad-signature"] ? "0".repeat(128) : createHmac("sha512", secret).update(`${timestamp}.`).update(raw).digest("hex");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-cas-timestamp": timestamp, "x-cas-signature": signature },
    body: raw,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => { throw new Error("Không gửi được webhook thử nghiệm"); });
  console.log(JSON.stringify({ transactionId, status: response.status, response: await response.json().catch(() => null) }));
  if (response.status !== (values["bad-signature"] ? 401 : 200)) process.exitCode = 1;
}

await send().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
