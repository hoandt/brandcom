import assert from "node:assert/strict";
import { test } from "node:test";
import { CassoDeeplinkError, createCassoDeeplinkClient } from "../src/lib/casso-deeplink";

const config = {
  baseUrl: "https://openapi.casso.vn",
  appId: "test-app",
  appSecret: "test-secret",
  redirectUrl: "https://open.casso.vn/api-deeplink",
};
const payment = { app: "acb", account: "00123456789", bankCode: "ICB", amount: 79_000, note: "QR123456", payeeName: "TEST ACCOUNT" };
const deeplinkUrl = "https://dl.cas.so/pay?app=acb&pa=00123456789%40icb&tn=QR123456";
const token = (value = "test-token") => Response.json({ access_token: value, expires_in: 900 });
const deeplink = () => Response.json({ deeplink: { requestToken: "test-request", deeplinkUrl } });

test("creates a Casso deeplink with the registered redirect and exact order details", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.origin, config.baseUrl);
    assert.equal(init.method, "POST");
    const headers = new Headers(init.headers);
    assert.equal(headers.get("content-type"), "application/json");
    const body = JSON.parse(String(init.body));
    if (url.pathname === "/oauth/token") {
      assert.deepEqual(body, { app_id: config.appId, app_secret: config.appSecret });
      return token();
    }
    assert.equal(url.pathname, "/deeplink/v1/create");
    assert.equal(headers.get("authorization"), "Bearer test-token");
    assert.deepEqual(body, {
      app: "acb", payeeAddress: "00123456789@icb", payeeName: "TEST ACCOUNT",
      amount: 79000, transactionNote: "QR123456", redirectUrl: config.redirectUrl,
    });
    return deeplink();
  });

  const cassoDeeplink = createCassoDeeplinkClient(config);
  assert.equal(await cassoDeeplink.create(payment), deeplinkUrl);
  assert.equal(await cassoDeeplink.create(payment), deeplinkUrl);
  assert.equal(request.mock.callCount(), 3);
});

test("shares a token refresh and refreshes only below sixty seconds to exp", async (t) => {
  let now = 1_795_000_000_000;
  t.mock.method(Date, "now", () => now);
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({
    access_token: "cached-token", expires_in: 900, exp: now / 1000 + 120,
  }));
  const client = createCassoDeeplinkClient(config);

  assert.deepEqual(await Promise.all([client.getToken(), client.getToken()]), ["cached-token", "cached-token"]);
  now += 60_000;
  await client.getToken();
  assert.equal(request.mock.callCount(), 1);
  now += 1_000;
  await client.getToken();
  assert.equal(request.mock.callCount(), 2);
});

test("lists apps for the requested platform with the bearer token", async (t) => {
  const fixture = { app: "acb", appName: "ACB ONE", appLogo: "https://shop.example/acb.png", fiName: "ACB", autofill: 1 };
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    if (url.pathname === "/oauth/token") return token();
    assert.equal(url.pathname + url.search, "/deeplink/v1/apps?os=android");
    assert.equal(init.method, "GET");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer test-token");
    return Response.json({ fiApps: [fixture] });
  });
  assert.deepEqual(await createCassoDeeplinkClient(config).listApps("android"), [fixture]);
});

test("refreshes a token once when create returns 401", async (t) => {
  let tokenCalls = 0;
  const authorization: (string | null)[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    if (url.pathname === "/oauth/token") return token(`token-${++tokenCalls}`);
    authorization.push(new Headers(init.headers).get("authorization"));
    return Response.json({ error: "unauthorized" }, { status: 401 });
  });

  await assert.rejects(createCassoDeeplinkClient(config).create(payment), { code: "unauthorized", status: 401 });
  assert.deepEqual(authorization, ["Bearer token-1", "Bearer token-2"]);
  assert.equal(tokenCalls, 2);
});

test("retries Casso gateway failures at most twice", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.pathname === "/oauth/token") return token();
    const status = ++calls === 1 ? 502 : 503;
    return Response.json({ error: "upstream_unavailable" }, { status });
  });

  await assert.rejects(createCassoDeeplinkClient(config).create(payment), { code: "upstream_unavailable", status: 503 });
  assert.equal(calls, 3);
});

test("reports exhausted quota without repeating the create request", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.pathname === "/oauth/token") return token();
    calls++;
    return Response.json({ error: "quota_exceeded" }, { status: 429 });
  });

  await assert.rejects(createCassoDeeplinkClient(config).create(payment), { code: "quota_exceeded", status: 429 });
  assert.equal(calls, 1);
});

test("rejects accented transfer notes before calling Casso", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => token());
  await assert.rejects(createCassoDeeplinkClient(config).create({ ...payment, note: "Thanh toán" }), {
    code: "invalid_transaction_note", status: 400,
  });
  assert.equal(request.mock.callCount(), 0);
});

test("rejects create responses that point outside the Casso payment host", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: URL) => url.pathname === "/oauth/token" ? token()
    : Response.json({ deeplink: { deeplinkUrl: "https://other.example/pay" } }));
  await assert.rejects(createCassoDeeplinkClient(config).create(payment), (error) =>
    error instanceof CassoDeeplinkError && error.code === "CASSO_INVALID_DEEPLINK");
});
