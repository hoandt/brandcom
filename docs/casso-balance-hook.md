# Casso Balance Hook

Auria stores signed Balance Hook deliveries in PostgreSQL. Checkout confirms an incoming VND transfer when its amount, receiving account and exact transfer note match a pending VietQR order. The existing order status refresh and **Kiểm tra thanh toán** also check saved events, including transfers that arrived before the order. Finance statement imports and bank-email reconciliation remain available.

## Configure the server

1. Set the server variables in [.env.example](../.env.example). Use the App credentials from Casso Open Platform. The default API origin is `https://openapi.casso.vn`.
2. Copy the Balance Hook account numbers and connection IDs from the portal into `CASSO_ACCOUNTS` and `CASSO_ACCOUNTS_ID`. Match each account number to its connection ID by position. Repeat the ID for each additional account in the same connection. Keep an empty account number for a connection pending verification.
3. If the app also uses Casso Transactions or a different Deeplink app, set the `CASSO_BALANCE_HOOK_ACCOUNTS` and `CASSO_BALANCE_HOOK_ACCOUNTS_ID` pair and, if needed, `CASSO_BALANCE_HOOK_APP_ID` and `CASSO_BALANCE_HOOK_APP_SECRET`. Statements can also use `CASSO_TRANSACTIONS_ACCOUNTS` and `CASSO_TRANSACTIONS_ACCOUNTS_ID` to keep their directory separate.
4. Apply the PostgreSQL migration with `npx prisma migrate deploy` and restart the server. The server claims each configured Balance Hook connection on startup and encrypts its connection token using the existing `AUTH_SECRET` or `NEXTAUTH_SECRET`. A restart also refreshes missing or invalid grants. Allow at least one minute before trying again after a provider rate limit.
5. In the Casso App's Webhooks settings, register the two public HTTPS destinations. Copy each complete `whsec_…` signing secret to its corresponding server variable and restart the server.

| Casso webhook type | URL | Server variable |
| --- | --- | --- |
| TRANSACTIONS | `https://auria.fit/api/casso/webhooks/transactions` | `CASSO_WEBHOOK_SECRET_TRANSACTIONS` |
| GRANT | `https://auria.fit/api/casso/webhooks/grant` | `CASSO_WEBHOOK_SECRET_GRANT` |

For local Casso deliveries, run `cloudflared tunnel --url http://localhost:3000` and use the tunnel's HTTPS hostname when registering both endpoints. Each endpoint returns HTTP 503 until its own signing secret is set. Connection and webhook secrets stay on the server.

The Casso portal's **Send test** action sends a signed `TEST` message without a transaction. A successful test returns HTTP 200 after signature verification. Transaction processing also requires the migration and an active claimed grant.

## Read saved balance events

Use the existing server-to-server API credentials. Account filters are exact, with leading zeroes preserved. Dates without a time use Vietnam calendar days. ISO timestamps with a timezone offset are also accepted. Results are sorted newest first, with 100 events per page by default. Set `limit` up to 200 and use `nextOffset` for the next page. Amounts and balances are serialized as decimal strings.

```bash
curl -fsS -G "${AURIA_BASE_URL:-http://localhost:3000}/api/casso/balance-events" \
  -H "X-App-Key: ${OPENAPI_APP_KEY}" \
  -H "X-Secret-Key: ${OPENAPI_SECRET_KEY}" \
  --data-urlencode "from=2026-12-14" \
  --data-urlencode "limit=10"
```

The response includes connection status, saved balances and a directory configuration error when the two account lists differ in length. It uses the local database for every read. The webhook journal keeps 30 days of delivery metadata and signed, accepted bodies. The transaction ledger is retained for reconciliation.

## Test signed delivery

Use a local test database and configure its own TRANSACTIONS signing secret. The script defaults to the first saved grant and account and prints the transaction ID for a repeat test. Its `test` environment events can exercise balance snapshots and are excluded from checkout confirmation.

```bash
node scripts/send-test-webhook.mjs
node scripts/send-test-webhook.mjs --bad-signature
node scripts/send-test-webhook.mjs --repeat "$TRANSACTION_ID"
```

Checkout accepts settlement events whose Casso `environment` is `prod`, `production` or `live`. Other signed events are still available through the internal API.

The Casso portal's `sandbox` sample can test the receiver with a fresh signature. The signature covers the exact body bytes, and its timestamp must be within five minutes of the server clock. A sample with an unknown grant ID is acknowledged and recorded in the webhook journal. Checkout reads `transaction.description` as the transfer note and recognizes `ACB Biz Official` as ACB.

Run the automated tests with `npx tsx --test tests/*.test.ts`. Set `CASSO_BALANCE_HOOK_TEST_DATABASE_URL` to a disposable PostgreSQL database with the migrations applied to include the persistence tests.
