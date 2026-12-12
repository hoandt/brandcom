# SwiftHub Webhook Agent Guide

## Purpose

Use this guide when implementing or testing order-event webhooks between Auria and an external system. Identify the sender, the receiver, and the system responsible for applying order changes. For Auria’s outbound webhook, Auria publishes the events and the external system receives them. The SwiftHub logger is available as a test destination.

The live endpoint at `https://callback.swifthub.net` is a **capture-only logger**. It stores deliveries for troubleshooting. A production workflow that updates orders requires a separate receiver or processing path.

## Current logger

- Send test deliveries to `POST /webhooks/test-agent`. The generic route is `POST /webhooks/{source}`.
- It accepts POST only, preserves the exact request body bytes, and stores valid JSON for searching.
- Each delivery gets its own row. The logger does not deduplicate deliveries.
- Port `8787` must stay bound to `127.0.0.1` behind Nginx.
- There is no public event-query API. Use approved read-only PostgreSQL access or the authorized SSH tunnel to inspect rows.
- A `202` response confirms capture only.
- The live VPS does not currently run the newer worker package.

### Synthetic test

Use only test data. Do not replay real customer orders to a live business endpoint.

```bash
curl -i -X POST 'https://callback.swifthub.net/webhooks/test-agent' \
  -H 'Content-Type: application/json' \
  -d '{"test":true,"source":"local-agent"}'
```

The public root and health paths are not exposed through the webhook proxy. The health endpoint is available locally at `http://127.0.0.1:8787/healthz`.

Run this query with authorized database access to inspect recent test deliveries.

```sql
SELECT id, received_at, source, method, path, provider_event_id,
       body_json, octet_length(body_raw) AS body_bytes
FROM webhook_events
WHERE source = 'test-agent'
ORDER BY received_at DESC
LIMIT 20;
```

The database is `hoan_webhook_log` and the role is `hoan_webhook_log_app`. Get credentials through the approved secret store or protected server `.env`. Never ask the user to paste credentials into chat, commit them, or print them in logs.

## External order system contract

Confirm the receiving system’s contract from its documentation or owner. Record the staging and production endpoints, authentication, supported order events, payload schema, and what a successful response acknowledges. If both systems are under your control, agree on the contract before deploying either side. A timestamped HMAC over the raw body is an option for a receiver you control.

Agree on a stable event ID for deduplicating retries and a stable source order ID for finding the same order across events. Establish how the receiver handles out-of-order changes. Confirm tenant, shop, or warehouse mappings only where the receiving system uses them. Include only the customer fields required by the workflow.

If SwiftHub will apply the events, verify the actual OMS write contract and reuse its existing ingestion path. Confirm the intended receiver or worker is deployed before enabling processing.

## Auria outbound events

Trace storefront checkout, OpenAPI order import, admin order and payment status updates, and customer cancellation. For changes to the import path, follow the [Auria OpenAPI agent brief](../openapi-orders-agent.md) and [order API contract](../../docs/openapi-orders.md).

- Use a transactional outbox. Save the event snapshot alongside the order mutation in the same database transaction, then deliver it after commit. Emit status events only when the status changes.
- Agree on which events to send. A starting set is `order.created`, `order.status_changed`, and `order.payment_status_changed`. If the receiver also imports orders into Auria, agree on how to prevent sync loops.
- Keep the same event ID and payload across retry attempts. Record the outcome so failed deliveries can be investigated or replayed.

## Rules for changes

1. Inspect the existing order routes, services, data model, and tests before editing. Reuse the existing order write path for any receiving workflow.
2. Verify duplicate delivery and a transient failure in staging. For an order sync, check the resulting order state and audit trail. A repeat delivery must leave one order and apply each reservation or stock change only once.
3. Keep credentials in protected environment configuration. Keep tokens, secrets, signatures, database URLs, and raw customer payloads out of application logs and reports.
4. Obtain authorization and staging evidence before enabling live business actions or changing production DNS, Nginx routes, PostgreSQL, Patroni, or etcd.

## Agent completion report

Report the routes and files changed, the sender and receiver, authentication, any required mappings, and verified retry behavior. Specify whether testing verified delivery capture or a persisted order change. List any missing contract details or staging checks.
