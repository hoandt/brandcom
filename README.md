This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Launching another brand

The storefront is designed to be deployed once per brand from the same codebase. Give each deployment its own database and configure its identity with environment variables:

```env
# Used in the browser for the logo, metadata, and cart namespace.
NEXT_PUBLIC_STORE_NAME="Your Brand"
NEXT_PUBLIC_STORE_TAGLINE="Your brand promise"
NEXT_PUBLIC_STORE_LOGO_URL="/your-brand-logo.svg"
NEXT_PUBLIC_SITE_URL="https://yourbrand.example"
NEXT_PUBLIC_CART_STORAGE_KEY="your-brand-cart"

# Initial database-backed store settings. These can later be edited in Admin > Settings.
DEFAULT_TENANT_ID="your-brand"
DEFAULT_STORE_NAME="Your Brand"
DEFAULT_LEGAL_NAME="Your Brand Company Ltd"
DEFAULT_STORE_TAGLINE="Your brand promise"
DEFAULT_SUPPORT_EMAIL="support@yourbrand.example"
DEFAULT_ORDER_PREFIX="YB"
```

Put a local logo in `public/` and use a root-relative URL such as `/your-brand-logo.svg`, or use an absolute CDN URL. If `NEXT_PUBLIC_STORE_LOGO_URL` is omitted, non-Auria brands receive a text wordmark; the original Auria deployment keeps its existing SVG logo.

Products, categories, content pages, orders, and store settings live in the configured database. Use a separate database for a fully independent brand catalog, then add products through the admin area or the supported import flow. Changing `NEXT_PUBLIC_CART_STORAGE_KEY` prevents carts from colliding when two brands share a parent domain.

## Zalo Social sign-in

Configure these values in the server environment alongside the existing `AUTH_SECRET` or `NEXTAUTH_SECRET`.

```env
ZALO_APP_ID=your-app-id
ZALO_SECRET_KEY=your-app-secret-key
ZALO_REDIRECT_URI=https://your-domain.example/api/auth/zalo/callback
```

In **Zalo App Management → Login**, add the Web platform and register the exact `ZALO_REDIRECT_URI` on the storefront origin. Restart the application to show **Continue with Zalo** on the storefront login page. First-time sign-in creates a customer account keyed to the Zalo app and user ID. [Zalo callback configuration](https://docs.zaloplatforms.com/docs/Social/social-api/tham-khao/cau-hinh-app-callback-url)

For domain verification, set `ZALO_SITE_VERIFICATION` to the `content` value Zalo provides. Deploy the storefront, then verify its HTTPS URL prefix under **Xác thực domain** in Zalo Developers.

## Zalo phone OTP service

Vietnamese checkout authenticates customers through a server-side OTP service. Configure these values only in the server environment; never expose them through `NEXT_PUBLIC_*` variables.

```env
AUTH_URL=https://your-domain.example
AUTH_TRUST_HOST=true
AUTH_SECRET=replace-with-a-strong-random-secret
FRONTEND_URL=https://your-domain.example

ZALO_OTP_SERVICE_URL=https://dev-zippy.up.railway.app
ZALO_OTP_SERVICE_TIMEOUT_MS=15000
# Optional when the OTP service requires bearer authentication:
ZALO_OTP_SERVICE_TOKEN=

# Defaults shown: three OTP sends per client IP every five minutes.
ZALO_OTP_SEND_IP_LIMIT=3
ZALO_OTP_SEND_IP_WINDOW_SECONDS=300
```

The browser calls this application only. OTP request and verification are proxied server-to-server through `ZALO_OTP_SERVICE_URL`. Keep `AUTH_SECRET` stable across deployments. The OTP service itself must require `ZALO_OTP_SERVICE_TOKEN` (or enforce an equivalent private-network policy); this application's rate limit cannot protect a publicly callable upstream URL from direct requests. Ensure the production reverse proxy overwrites `CF-Connecting-IP`, `X-Vercel-Forwarded-For`, `X-Real-IP`, or `X-Forwarded-For` with the trusted client IP.

After changing the Prisma schema, synchronize the database and regenerate the client before building:

```bash
npx prisma db push
npx prisma generate
```

## Server-to-server OpenAPI

Full integration documentation: [`docs/openapi-orders.md`](docs/openapi-orders.md). A reusable maintenance brief is available at [`.agents/openapi-orders-agent.md`](.agents/openapi-orders-agent.md).

Configure two server-only credentials. Do not prefix these variables with `NEXT_PUBLIC_`:

```env
OPENAPI_APP_KEY=replace-with-an-app-key
OPENAPI_SECRET_KEY=replace-with-a-long-random-secret
```

Interactive Swagger documentation is available at `GET /api/openapi/docs`, and the OpenAPI 3.1 JSON document is available at `GET /api/openapi`. The API supports `POST /api/openapi/orders` and `POST /api/openapi/products`. Create an order with:

```bash
curl -X POST http://localhost:3000/api/openapi/orders \
  -H 'Content-Type: application/json' \
  -H 'X-App-Key: replace-with-an-app-key' \
  -H 'X-Secret-Key: replace-with-a-long-random-secret' \
  -d '{
    "orderNumber": "EXTERNAL-10001",
    "customer": {
      "name": "Nguyen Van A",
      "phone": "0900000000",
      "email": "customer@example.com",
      "address": "Ho Chi Minh City"
    },
    "paymentMethod": "COD",
    "shippingFee": 30000,
    "discount": 0,
    "items": [{ "sku": "YOUR-SKU", "quantity": 1 }]
  }'
```

Orders are priced from the current variant price unless `unitPrice` is supplied. Inventory allocation and order creation run in one serializable transaction. Reusing an `orderNumber` returns HTTP `409` instead of creating a duplicate.

## Outbound order webhooks

Set these variables on the Auria server. Use the full URL of your external system’s `POST /webhooks/auria` endpoint and two independently generated secrets.

```env
ORDER_WEBHOOK_URL=https://orders.example.com/webhooks/auria
ORDER_WEBHOOK_SECRET=replace-with-the-receivers-shared-signing-secret
ORDER_WEBHOOK_DISPATCH_SECRET=replace-with-a-separate-scheduler-secret
```

Apply the Prisma migration and generate the client before running the updated app.

```bash
npx prisma migrate deploy
npx prisma generate
```

Auria attempts initial delivery in the background after responding to the order request. Configure your scheduler to call the dispatcher about once a minute to retry failed attempts and pick up events left by interrupted requests. Each call processes up to ten due events. The dispatcher secret stays between Auria and the scheduler.

```bash
curl -fsS -X POST "${AURIA_BASE_URL}/api/internal/webhooks/dispatch" \
  -H "Authorization: Bearer ${ORDER_WEBHOOK_DISPATCH_SECRET}"
```

Auria queues `order.created` for checkout and OpenAPI imports, `order.status_changed` for status changes including cancellation, and `order.payment_status_changed` for payment status changes. An imported order’s initial states are included in `order.created`. Events are queued with the same database transaction as the order change. Event collection starts when `ORDER_WEBHOOK_URL` is set and the migration is applied. Checkout can continue while the migration is pending. Existing orders are eligible for future status events. Activation does not backfill past events.

Each POST contains `id`, `type`, `schemaVersion`, `occurredAt`, and `data.order`. The order snapshot includes its ID, number, version, statuses, currency, total, and line items with SKU, quantity, and unit price. Money amounts are decimal strings. Status events include `data.change` with `field`, `from`, and `to`. The snapshot omits customer contact and shipping address fields.

Verify `X-Auria-Webhook-Signature` against `v1=` plus the hex HMAC-SHA256 of `${id}.${timestamp}.${rawBody}` using `ORDER_WEBHOOK_SECRET`. Read `id` and the Unix timestamp in seconds from `X-Auria-Webhook-Id` and `X-Auria-Webhook-Timestamp`. Use the raw body bytes, compare signatures in constant time, reject timestamps outside a short window such as five minutes, and check that the signed header ID equals the event ID in the body.

Deduplicate by event `id` and return `2xx` after accepting the event durably, including for duplicates. Deliveries may arrive out of order. Use `data.order.version` to prevent older snapshots from overwriting newer ones. A single admin update can produce two distinct events with the same order version. Each retry keeps the original event ID and body and signs them with a fresh timestamp.

Auria retries network failures, HTTP `408`, `429`, and `5xx` with backoff, up to eight attempts. Other non-`2xx` responses are recorded as failures. Inspect the `OrderWebhookOutbox` table for delivery state, attempts, and response status.

## Pancake POS order sync

Apply the Pancake Prisma migrations and generate the client before enabling sync. In **Admin → Integrations → Add platform**, choose **Pancake POS** and enter the shop ID and API token. Auria checks catalog access and encrypts the token using the server's existing authentication secret. Existing `PANCAKE_SHOP_ID` and `PANCAKE_API_KEY` environment settings remain available until an admin saves a token for that shop.

The default shop receives new orders. Changing the default keeps existing orders assigned to their original shops. Open **Map products** from the appropriate shop card to manage that shop’s variant links.

In **Map warehouses**, link each Auria warehouse to a warehouse in the same Pancake shop. Once warehouse routing is configured, new Pancake orders use the warehouse recorded in Auria’s inventory allocations. All allocations must resolve to one Pancake warehouse. Items without a recorded allocation use the configured fallback. Orders with incomplete or split routing stay available for review and retry in **Linked platforms**.

On the mapping page, **Match and save by SKU** scans the Pancake catalog and saves one-to-one SKU matches after the scan completes. It ignores case and surrounding whitespace, preserves existing links, and reports unmatched, duplicate, and locked variants.

New storefront orders queue automatically. For existing orders, use **Linked platforms → Sync to Pancake** in Admin Orders. Auria sends VND amounts and uses the saved variant links in **Pancake Products**. For unmapped items, the Auria SKU must match the target Pancake SKU. Mapping changes apply to future Pancake order creation attempts. Auria exports fulfillment status and verified VietQR payments. Check the payment field and courier COD on a test order before enabling live sync.

Set `ORDER_WEBHOOK_DISPATCH_SECRET` on the server and schedule this call about once a minute to recover work left pending after an interruption. Each call processes up to five orders across connected shops.

```bash
curl -fsS -X POST "${AURIA_BASE_URL}/api/internal/pancake/dispatch" \
  -H "Authorization: Bearer ${ORDER_WEBHOOK_DISPATCH_SECRET}"
```

Use **Retry sync** for rejected requests after resolving the cause. A verified VietQR payment triggers a lookup when Pancake creation is uncertain. Auria sends the payment update when it confirms one active Pancake order with the exact Auria reference. For orders that still need verification, use **Check Pancake** and enter the Pancake order ID if needed.

### Receive Pancake changes and forward them to SwiftHub

Use `POST /api/webhooks/pancake` on the public Auria domain. Auria saves each authenticated delivery before acknowledging it, then sends the original JSON bytes to `https://api.swifthub.net/api/webhook/v1/Pancake/receive`. Order updates use the verified Pancake order link for the sending shop.

1. Apply migration `20261230120000_add_pancake_webhook_deliveries`, run `npx prisma generate`, and deploy the app.
2. Set `PANCAKE_WEBHOOK_SHOPS` on the server. Replace the example shop ID and use a distinct random secret per shop. If SwiftHub requires request headers, copy their names and values from the existing integration into that shop's optional `swiftHubHeaders` object.

   ```dotenv
   PANCAKE_WEBHOOK_SHOPS='{"12345":{"secret":"your-random-webhook-secret"}}'
   ```

3. Verify the authenticated `POST /api/internal/pancake/dispatch` schedule above runs every minute. It recovers both SwiftHub forwards and local order updates after an interruption.
4. In Pancake POS, open **Settings → Apps → Webhook/API → Webhook URL**. Set the URL to `https://auria.fit/api/webhooks/pancake` for the Auria storefront, enable **Orders** alongside the data types SwiftHub already receives, and add the request header `X-Pancake-Webhook-Secret` with that shop's secret. [Pancake webhook settings](https://pos.pancake.vn/developers/api/en/webhooks)

| Pancake order status | Current Auria status | Automatic change |
| --- | --- | --- |
| `2` Shipped | `PENDING`, `PROCESSING` | Set `SHIPPED` |
| `3` Received or `16` Collected money | `PENDING`, `PROCESSING`, `SHIPPED` | Set `DELIVERED` |
| `6` Cancelled | `PENDING`, `PROCESSING` | Set `CANCELLED` and restore reserved inventory once |

Packing, returns, deleted orders, and other data types are forwarded to SwiftHub. Payment updates continue through the existing payment workflow. For fulfillment, the receiver checks both the shop and the linked order ID, verifies `custom_id` when supplied, and skips snapshots older than the latest observed `updated_at`. If an order webhook arrives while Auria is creating its Pancake link, the local update can retry after the link is saved. [Pancake order status definitions](https://docs.pancake.biz/pos/st-f13/st-p3?lang=en)

Each SwiftHub retry carries the same body and `Idempotency-Key`. SwiftHub can use the key to deduplicate if its response is lost. Inspect `PancakeWebhookDelivery` for each destination's `outcome`, `responseCode`, `attemptCount`, and `nextAttemptAt`. Failures retry with backoff up to one hour between attempts. Successful jobs clear their saved payload.

## VietQR payment QR

Configure the merchant bank account with server-only environment variables. `VIETQR_CALLBACK_SECRET` authenticates payment confirmations; it is not used to build the customer QR code and must never be exposed to the browser.

```env
# Six-digit NAPAS bank BIN from https://api.vietqr.io/v2/banks
VIETQR_BANK_BIN=<your-six-digit-bank-bin>
VIETQR_ACCOUNT_NUMBER=<your-bank-account-number>
VIETQR_ACCOUNT_NAME="YOUR ACCOUNT NAME"

# A separate secret shared only with the payment-confirmation service
VIETQR_CALLBACK_SECRET=replace-with-a-long-random-secret
```

The checkout confirmation and order details show the saved VietQR order’s payment options. The order query refreshes when the backend confirms payment. A signed-in buyer who repeats an identical VietQR checkout within 30 minutes can resume the existing unpaid order and keep its transfer reference. This applies to checkouts with zero manually entered voucher codes.

On mobile, customers can show or save the QR code, copy the transfer details, or choose a bank app. Auria prepares supported payment links from the saved recipient, amount, and transfer note. Desktop displays the QR inline. [QRViet app registry](https://github.com/nghiepdev/qrviet/blob/3266762/src/data/bank-apps.json)

The bank account number and holder name are intentionally shown to the paying customer. The callback secret and bank configuration remain server-side. If any merchant-account variable is missing or invalid, the order page shows an unavailable message instead of a partial or incorrect QR.

**Tôi đã chuyển khoản** records the first report time for Admin Orders. **Kiểm tra thanh toán** checks saved Casso transactions and verified bank-email deliveries for the order’s transfer note, receiving account, and exact VND amount. Only a verified matching transfer can be applied by this check. Apply the VietQR transfer-report and receipt migrations when deploying this flow.

### Casso Deeplink

Configure the Casso app in the server environment.

```env
CASSO_BASE_URL=https://openapi.casso.vn
CASSO_APP_ID=<app-id>
CASSO_APP_SECRET=<app-secret>
CASSO_REDIRECT_URL=https://open.casso.vn/api-deeplink
```

The Public Starter Key uses the Casso demo return URL shown above. A Private App can return to the saved checkout order when its registered redirect URI is `https://<store-host>/api/checkout/bank/return` and `CASSO_REDIRECT_URL` matches it exactly.

`POST /api/checkout/deeplink` accepts `{ "orderId": "...", "app": "acb", "platform": "ios" }` for a signed-in customer's pending VietQR order. It returns `{ "deeplinkUrl": "..." }`. Auria reads the recipient, amount, and transfer note from the order.

## Casso bank statements

Open **Admin → Finance → Casso statements** to select an existing connection or bank account and fetch a date range. Each click on **Fetch transactions** requests one statement for the selected connection. Auria saves the transactions in PostgreSQL and reconciles matching pending VietQR orders. Checkout checks read those saved records.

```env
CASSO_TRANSACTIONS_APP_ID=<transactions-app-id>
CASSO_TRANSACTIONS_APP_SECRET=<transactions-app-secret>
CASSO_ACCOUNTS_ID=<connection-id>
# Optional account labels and numbers to show before the first fetch
# CASSO_ACCOUNTS='[{"connectionId":"<connection-id>","label":"Company bank","accounts":["<account-number>","<another-account-number>"]}]'
```

`CASSO_ACCOUNTS_ID` accepts multiple comma-separated IDs or a JSON array. `CASSO_ACCOUNTS` accepts multiple connection objects. Keep bank account numbers as strings. On each fetch, Auria adds the account numbers returned by Casso to the directory and preserves every account's transactions.

Apply the Prisma migrations to `DATABASE_URL` and regenerate Prisma Client to enable the statement tables.

Set the server-only `FINANCE_PIN` to unlock the Finance section after signing in as an admin. The unlock lasts 30 minutes. **Lock Finance** ends it early.

**Admin → Finance → Bank app returns** shows redirects from `/api/checkout/bank/return`, including the destination and the order when it can be matched. Auria writes the log to PostgreSQL after sending the redirect. Apply the bank app return log migration before deploying this page.

## Casso Balance Hook

Casso can send signed balance changes to Auria. Saved incoming transfers can confirm pending VietQR orders and are available to internal systems through the balance events API. [Set up the webhooks and test delivery](docs/casso-balance-hook.md).

## Inbound VietQR payment callback

For a payment system you operate, use `POST /api/payments/vietqr/callback` on the public HTTPS Auria server. Apply the VietQR receipt migration, regenerate Prisma Client, and set the same dedicated `VIETQR_CALLBACK_SECRET` on both servers. Generate it with `openssl rand -hex 32` and keep it in server-side secret storage.

Send a callback only after your bank feed confirms a completed incoming transfer to the merchant account. The generated QR uses the Auria `orderNumber` with punctuation removed because bank transfer content accepts only letters and numbers. For checkout references starting with `QR` followed by 23 uppercase hexadecimal characters, send the reference as the `orderNumber`. For other references, normalize the received transfer content the same way, resolve it to the saved order, and send that order's canonical `orderNumber`. Use a stable `transactionId` that uniquely identifies the bank transfer across every account your system forwards. Send `amount` as a positive whole VND number. Auria compares it to the saved order total, including shipping and discounts.

```js
import { createHmac } from "node:crypto";

const body = JSON.stringify({
  transactionId: "bank-123:TX-45820",
  orderNumber: "ORD-123",
  amount: 159000,
  currency: "VND",
});
const timestamp = String(Math.floor(Date.now() / 1000));
const signature = createHmac("sha256", process.env.VIETQR_CALLBACK_SECRET)
  .update(timestamp + "." + body, "utf8")
  .digest("hex");

const response = await fetch("https://your-auria-domain.example/api/payments/vietqr/callback", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Auria-VietQR-Timestamp": timestamp,
    "X-Auria-VietQR-Signature": "sha256=" + signature,
  },
  body,
});
```

Sign the exact body bytes sent over HTTP. Auria accepts timestamps within five minutes of its clock. On retries after a network error or `5xx`, reuse the transaction ID and body and generate a fresh timestamp and signature.

| Response | Meaning |
| --- | --- |
| `200 PAID` | Auria recorded the receipt and marked the order paid. |
| `200 ALREADY_APPLIED` | The same transfer was already applied. |
| `401 INVALID_SIGNATURE` | Check the shared secret, timestamp and exact body bytes. |
| `404 ORDER_NOT_FOUND` | Check the transfer’s order reference. |
| `409` | The transaction conflicts with an existing receipt, the order is ineligible, or it requires review. |
| `422` | The payload, currency or amount is invalid. Review mismatches before retrying. |
| `503 PAYMENT_ORDER_PENDING` | Keep the confirmed bank transfer in your retry queue. The customer has yet to place the order with this checkout reference. |
| `503` | Check callback configuration and migration status, then retry. |

Eligible orders are pending VietQR orders, stored as `VNPAY` or `VIETQR`. A confirmed transfer updates `paymentStatus` to `PAID`. Fulfillment continues through the existing order workflow. Auria records the receipt and queues its outbound `order.payment_status_changed` event in the same transaction when the outbound webhook is configured.

### SwiftHub banking transfer deliveries

Use the same callback URL for the dispatcher's `banking-transfer` and `payment.received` destination. Set `VIETQR_DISPATCHER_SECRET` to the destination's full signing secret, including its `whsec_` prefix when present. Keep the direct callback key in `VIETQR_CALLBACK_SECRET`.

The dispatcher sends `X-Webhook-Timestamp` and `X-Webhook-Signature` in the form `t=<timestamp>,v1=<lowercase hex>`. Auria verifies HMAC-SHA256 over `<timestamp>.<exact request body>` and requires the matching `X-Webhook-Source` and `X-Webhook-Event` headers. The same five-minute window applies. Generate a fresh signature when retrying and keep the existing transfer ID.

Use **Send test** in the dispatcher to verify connectivity. A signed, valid event with `test: true` returns `200 TEST_ACCEPTED` without applying a payment. For a real event, Auria requires the configured receiving bank and account, a positive whole VND amount, and a stable `data.transaction_id` or `external_order_id`. Use a single checkout `QR` reference in `data.content` or send the saved order's exact reference. Auria also resolves punctuation-free references generated by older checkouts using the current order prefix and rejects ambiguous matches. A successful payment or retry returns `PAID` or `ALREADY_APPLIED` with the order's `paymentStatus` at verification. A retry after a refund reports the refund status and leaves it in place.

Open **Admin → Finance → VietQR reconciliation** to review signed deliveries and look up an order number, transaction ID, or event ID. Auria records delivery outcomes, matching orders, amounts, bank timestamps, and transfer identifiers. The journal stores callback bodies and their SHA-256 digests so checkout can recover verified transfers that arrived before the order was saved. Signature headers remain outside the journal. When Auria marks an order paid, it writes the receipt and reconciliation record in the same transaction as the order and its sync events. Apply the callback-log migrations before deploying this version.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## SwiftHub Affiliate

The Auria storefront loads the SwiftHub website tag, and new orders use `/vi/checkout/thank-you?orderNumber=…` for Vietnamese purchase recognition. Generate the read-only `orders:read` token under **Admin → Webhooks**. Configure the lookup URL as `https://auria.fit/api/orders/{orderId}`. SwiftHub sends `Authorization: Bearer <token>` and receives a merchandise-only snapshot for an order with an original SwiftHub click. [Configuration and status mapping](docs/openapi-orders.md#swifthub-affiliate-order-lookup)

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
### New-order email notifications

Orders created through storefront checkout or the OpenAPI order endpoint send a simple admin email. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`. Set `ORDER_NOTIFICATION_EMAIL` to choose the recipient; it falls back to `SMTP_USER`. `SMTP_PREFER_IPV4=true` forces IPv4 for hosts that have unreliable IPv6 SMTP connectivity. Notification failures are logged and do not fail a completed order.
