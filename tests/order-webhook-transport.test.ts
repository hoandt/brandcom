import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { test } from "node:test";
import { parseOrderWebhookUrl, sendSignedOrderWebhook } from "../src/lib/order-webhook-transport";

test("the webhook URL policy accepts HTTPS and protects local destinations", () => {
  assert.equal(parseOrderWebhookUrl("https://example.com/webhooks/auria")?.pathname, "/webhooks/auria");
  assert.equal(parseOrderWebhookUrl("http://example.com/webhooks/auria"), null);
  assert.equal(parseOrderWebhookUrl("https://localhost/webhooks/auria"), null);
  assert.equal(parseOrderWebhookUrl("https://127.0.0.1/webhooks/auria"), null);
  assert.equal(parseOrderWebhookUrl("https://user:secret@example.com/webhooks/auria"), null);
});

test("a test event is signed and a receiver redirect is returned to the caller", async () => {
  const event = { id: "test-event", body: JSON.stringify({ type: "webhook.test" }) };
  const secret = "test-only-signing-secret";
  const received: { path?: string; signature?: string; timestamp?: string; id?: string; body?: string }[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      received.push({
        path: request.url,
        id: String(request.headers["x-auria-webhook-id"]),
        signature: String(request.headers["x-auria-webhook-signature"]),
        timestamp: String(request.headers["x-auria-webhook-timestamp"]),
        body,
      });
      response.writeHead(302, { Location: "/unexpected" }).end();
    });
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address() as AddressInfo;
    const url = new URL(`http://localhost:${address.port}/webhooks/auria`);
    assert.equal(await sendSignedOrderWebhook({ url, secret }, event), 302);
    assert.equal(received.length, 1);
    const [request] = received;
    assert.equal(request.path, "/webhooks/auria");
    assert.equal(request.id, event.id);
    assert.equal(request.body, event.body);
    assert.match(request.timestamp ?? "", /^\d+$/);
    const expected = createHmac("sha256", secret).update(`${event.id}.${request.timestamp}.${event.body}`).digest("hex");
    assert.equal(request.signature, `v1=${expected}`);
  } finally {
    server.close();
  }
});
