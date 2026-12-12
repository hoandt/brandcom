import assert from "node:assert/strict";
import { test } from "node:test";
import { generateQR } from "vietqr";
import { createVietQrPaymentDetails, generateVietQrPng, generateVietQrSvg, getVietQrPaymentDetails, getVietQrTransferContent, isVietQrPaymentMethod } from "../src/lib/vietqr";
import { detectVietQrAppPlatform, findSelectedVietQrBankApp, isAcbPaymentUri, isCassoLaunchBankAppUrl, isCassoPrefilledBankAppUrl, isNativeBankAppUrl, requestOrderBankAction, searchVietQrBankApps } from "../src/lib/vietqr-bank-apps";
import { checkoutRequestOrigin, resolveBankAppReturn } from "../src/lib/vietqr-checkout-navigation";
import { offlineVietQrApps } from "../src/lib/vietqr-offline-directory";

test("VietQR payment methods include the existing checkout value", () => {
  assert.equal(isVietQrPaymentMethod("VNPAY"), true);
  assert.equal(isVietQrPaymentMethod("VIETQR"), true);
  assert.equal(isVietQrPaymentMethod("COD"), false);
});

test("the transfer content is bank-safe and remains tied to the order", () => {
  assert.equal(getVietQrTransferContent("ORD-1764900000000-123"), "ORD1764900000000123");
  assert.equal(getVietQrTransferContent("ĐƠN hàng #42"), "DONhang42");
});

test("a VietQR PNG is generated offline for a pending order", async () => {
  const png = await generateVietQrPng({
    config: {
      bankBin: "970415",
      accountNumber: "113366668888",
      accountName: "AURIA VIET NAM",
    },
    orderNumber: "ORD-1764900000000-123",
    amount: 159000,
  });

  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(png.byteLength > 500);
});

test("the on-screen VietQR can be rendered as an SVG", async () => {
  const svg = await generateVietQrSvg({
    config: { bankBin: "970415", accountNumber: "0000000000", accountName: "TEST ACCOUNT" },
    orderNumber: "TEST-123",
    amount: 159000,
  });

  assert.match(svg.toString("utf8"), /^<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg.toString("utf8"), /<path\b/);
});

test("the order retains the recipient bank and original transfer details", () => {
  const payment = getVietQrPaymentDetails({
    id: "test",
    orderNumber: "DIFFERENT REFERENCE",
    totalAmount: "207000",
    vietQrPayment: { bankBin: "970416", accountNumber: "00123456789", accountName: "TEST ACCOUNT", transferContent: "QRABC123" },
  });
  assert(payment);
  assert.equal(payment.bankCode, "acb");
  assert.equal(payment.accountNumber, "00123456789");
  assert.equal(payment.transferContent, "QRABC123");
  assert.equal(payment.amount, 207000);
});

test("the VietQR payload matches the QR image and preserves leading zeroes", async () => {
  const config = { bankBin: "970416", accountNumber: "00123456789", accountName: "TEST ACCOUNT" };
  const payment = createVietQrPaymentDetails(config, "/api/orders/test/vietqr", 79000, "QRABC123");
  const generated = await generateQR({
    acqId: config.bankBin, accountNo: config.accountNumber, accountName: config.accountName,
    amount: payment.amount, addInfo: payment.transferContent, template: "text",
  });
  assert.equal(payment.qrPayload, generated.data?.qrCode);
  assert.match(payment.qrPayload, /0006970416011100123456789/);
});

test("offline bank search accepts BINs, app codes, and names without accents", () => {
  assert.deepEqual(searchVietQrBankApps(offlineVietQrApps, "  970416  ").map((app) => app.appId), ["acb"]);
  assert.equal(searchVietQrBankApps(offlineVietQrApps, "a   chau")[0]?.appId, "acb");
  assert.equal(searchVietQrBankApps(offlineVietQrApps, "mb")[0]?.appId, "mb");
  assert.equal(searchVietQrBankApps(offlineVietQrApps, "971101")[0]?.appId, "zalopay");
});

test("a bank search can find multiple apps while selection uses the exact app ID", () => {
  const acb = offlineVietQrApps.find((app) => app.appId === "acb");
  assert(acb);
  const biz = { ...acb, appId: "acb-biz", name: "ACB ONE BIZ", type: 2 as const };
  assert.deepEqual(searchVietQrBankApps([acb, biz], "970416").map((app) => app.appId), ["acb", "acb-biz"]);
  assert.equal(findSelectedVietQrBankApp([acb, biz], "acb-biz"), biz);
  assert.equal(findSelectedVietQrBankApp([acb, biz], acb.shortName), undefined);
});

test("bank handoff accepts only native links without hosted fallbacks", () => {
  assert.equal(isNativeBankAppUrl("acbone://FUTE/external/transactions/v1/qrcode?sig=test%2Bsignature"), true);
  assert.equal(isNativeBankAppUrl("intent://pay#Intent;scheme=acbone;package=mobile.acb.com.vn;end"), true);
  assert.equal(isNativeBankAppUrl("https://dl.vietqr.io/pay?app=acb"), false);
  assert.equal(isNativeBankAppUrl("javascript://x"), false);
  assert.equal(isNativeBankAppUrl("intent://pay#Intent;scheme=https;end"), false);
  assert.equal(isNativeBankAppUrl("intent://pay#Intent;scheme=acbone;S.browser_fallback_url=https%3A%2F%2Fexample.com;end"), false);
});

const acbRoute = "acbone://FUTE/external/transactions/v1/qrcode";
const signedFixture = `${acbRoute}?sig=content%2bsignature%3D&data=a%20b&tag=2&tag=1`;

test("ACB validation requires the documented native route and an opaque payment query", () => {
  assert.equal(isAcbPaymentUri(signedFixture), true);
  for (const invalid of [
    "acbone://",
    "acbone://launch",
    acbRoute,
    `${acbRoute}?`,
    `${acbRoute}?sig=`,
    `${acbRoute}?ba=123@acb&am=79000&tn=ORDER123`,
    `${signedFixture}#fragment`,
    signedFixture.replace("FUTE", "untrusted@FUTE"),
    signedFixture.replace("FUTE", "OTHER"),
    signedFixture.replace("qrcode", "other"),
    signedFixture.replace("/external", "/other/../external"),
    signedFixture.replace("acbone://", "https://"),
  ]) {
    assert.equal(isAcbPaymentUri(invalid), false, invalid);
  }
});

test("ACB accepts the signed Casso route on iOS and the exact bank intent on Android", () => {
  const query = "?redirectUrl=https%253A%252F%252Fshop.example&timeStamp=1764900000000&signature=fixture%2Bsign%3D&qrCode=0002010000";
  const ios = `acbone://CASSO/external/transactions/v1/qrcode${query}`;
  const android = `intent://CASSO/external/transactions/v1/qrcode${query}#Intent;scheme=acbone;package=mobile.acb.com.vn;end`;

  assert.equal(isAcbPaymentUri(ios, "ios"), true);
  assert.equal(isAcbPaymentUri(ios, "ios", "0002010000"), true);
  assert.equal(isAcbPaymentUri(ios, "ios", "0002019999"), false);
  assert.equal(isAcbPaymentUri(android, "android"), true);
  assert.equal(isAcbPaymentUri(android, "ios"), false);
  assert.equal(isAcbPaymentUri(android.replace("mobile.acb.com.vn", "untrusted.app"), "android"), false);
  assert.equal(isAcbPaymentUri(ios.replace("signature=fixture%2Bsign%3D&", ""), "ios"), false);
  assert.equal(isAcbPaymentUri(`${ios}&signature=duplicate`, "ios"), false);
});

test("Casso launch-only links use the selected platform and carry no order data", () => {
  assert.equal(isCassoLaunchBankAppUrl("vietcombankmobile://", "ios"), true);
  const android = "intent://#Intent;scheme=tcb;package=vn.com.techcombank.bb.app;end";
  assert.equal(isCassoLaunchBankAppUrl(android, "android"), true);
  assert.equal(isCassoLaunchBankAppUrl(android, "ios"), false);
  assert.equal(isCassoLaunchBankAppUrl("tcb://?account=00123456789", "ios"), false);
  assert.equal(isCassoLaunchBankAppUrl(android.replace(";end", ";S.browser_fallback_url=https%3A%2F%2Fexample.com;end"), "android"), false);
});

test("Casso validates the order's QR and the prefilled bank routes on both platforms", () => {
  const qr = "00020100001234567890";
  const signed = "timestamp=1795000000000&signature=fixture%2Bsig%3D";
  const returnTarget = encodeURIComponent("https://open.casso.vn/app/deeplink/return");
  const cases = [
    ["ocb", "https", "newomni.onelink.me/sMc7/transferapptoapp", "vn.com.ocb.awe", `qrvalue=${qr}&redirect_url=${returnTarget}&${signed}`],
    ["icb", "vietinbankipay", "host.qrTransfer", "com.vietinbank.ipay", `qrContent=${qr}&callbackurl=${returnTarget}&${signed}`],
    ["mb", "mbbank", "applink", "com.mbmobile", `qrContent=${qr}&callbackurl=${returnTarget}&${signed}`],
  ];
  for (const [app, scheme, target, packageName, query] of cases) {
    const ios = `${scheme}://${target}?${query}`;
    const android = `intent://${target}?${query}#Intent;scheme=${scheme};package=${packageName};end`;
    assert.equal(isCassoPrefilledBankAppUrl(ios, app, "ios", qr), true);
    assert.equal(isCassoPrefilledBankAppUrl(android, app, "android", qr), true);
    assert.equal(isCassoPrefilledBankAppUrl(android, app, "ios", qr), false);
    assert.equal(isCassoPrefilledBankAppUrl(ios, app, "ios", "0002019876"), false);
    assert.equal(isCassoPrefilledBankAppUrl(android.replace(packageName, "com.untrusted.app"), app, "android", qr), false);
    assert.equal(isCassoPrefilledBankAppUrl(ios.replace("&signature=fixture%2Bsig%3D", ""), app, "ios", qr), false);
  }
});

test("BIDV requires the signed envelope and the expected Android app", () => {
  const query = "source=CASSO&data=b3BhcXVl&signature=fixture%2Bsig%3D";
  const ios = `bidv.smartbanking.partner://payment?${query}`;
  const android = `intent://payment?${query}#Intent;scheme=bidv.smartbanking.partner;package=com.vnpay.bidv;end`;
  assert.equal(isCassoPrefilledBankAppUrl(ios, "bidv", "ios"), true);
  assert.equal(isCassoPrefilledBankAppUrl(android, "bidv", "android"), true);
  assert.equal(isCassoPrefilledBankAppUrl(ios.replace("data=b3BhcXVl&", ""), "bidv", "ios"), false);
  assert.equal(isCassoPrefilledBankAppUrl(android.replace("com.vnpay.bidv", "com.example.payment"), "bidv", "android"), false);
});

test("the browser accepts only the expected OCB universal link for an OCB action", async (t) => {
  const href = "https://newomni.onelink.me/sMc7/transferapptoapp?qrvalue=0002011234&redirect_url=return&timestamp=1795000000000&signature=fixture%2bsig%3D";
  const action = { kind: "prefilled", href };
  const request = t.mock.method(globalThis, "fetch", async () => Response.json(action));
  const signal = new AbortController().signal;
  assert.deepEqual(await requestOrderBankAction("order-123", { payerBank: "ocb", platform: "ios" }, signal), action);
  await assert.rejects(requestOrderBankAction("order-123", { payerBank: "vcb", platform: "ios" }, signal), /INVALID_BANK_LINK/);
  request.mock.mockImplementation(async () => Response.json({ ...action, href: href.replace("newomni.onelink.me", "example.com") }));
  await assert.rejects(requestOrderBankAction("order-123", { payerBank: "ocb", platform: "ios" }, signal), /INVALID_BANK_LINK/);
});

test("the signed ACB URI preserves spaces in the VietQR transfer note", async (t) => {
  const href = "acbone://CASSO/external/transactions/v1/qrcode?redirectUrl=demo&timeStamp=1795000000000&signature=test%2Bsig&qrCode=000201Thanh toan DH123";
  const action = { kind: "prefilled", href };
  assert.equal(isAcbPaymentUri(href, "ios", "000201Thanh toan DH123"), true);
  assert.equal(isNativeBankAppUrl(href.replace("redirectUrl=demo", "redirectUrl=bad value")), false);
  assert.equal(isNativeBankAppUrl("mbbank://applink?qrContent=abc def"), false);

  t.mock.method(globalThis, "fetch", async () => Response.json(action));
  assert.deepEqual(await requestOrderBankAction("order-123", { payerBank: "acb", platform: "ios" }, new AbortController().signal), action);
});

test("the bank return origin uses the public checkout address behind a proxy", () => {
  const url = "https://localhost:3000/api/orders/order-123/bank-link";
  const request = new Request(url, { headers: { Origin: "https://shop.example", Host: "localhost:3000" } });
  assert.equal(checkoutRequestOrigin(request), "https://shop.example");
  assert.equal(checkoutRequestOrigin(new Request(url, { headers: { Host: "shop.example" } })), "https://shop.example");
});

test("the bank return records checkout and fallback destinations without keeping malformed context", () => {
  assert.deepEqual(resolveBankAppReturn("th:order_123"), {
    location: "/th/checkout?paymentOrder=order_123",
    destination: "/th/checkout",
    outcome: "CHECKOUT",
    orderId: "order_123",
  });
  assert.deepEqual(resolveBankAppReturn(undefined), {
    location: "/vi/account/orders",
    destination: "/vi/account/orders",
    outcome: "MISSING_CONTEXT",
    orderId: null,
  });
  assert.deepEqual(resolveBankAppReturn("vi:https://example.test"), {
    location: "/vi/account/orders",
    destination: "/vi/account/orders",
    outcome: "INVALID_CONTEXT",
    orderId: null,
  });
});

test("bank selection sends the payer and platform and preserves the signed URI", async (t) => {
  const { signal } = new AbortController();
  const selection = { payerBank: "acb", platform: "ios" } as const;
  const signedAction = { kind: "prefilled", href: signedFixture };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/api/orders/order-123/bank-link");
    assert.equal(init.method, "POST");
    assert.equal(init.cache, "no-store");
    assert.deepEqual(JSON.parse(String(init.body)), selection);
    assert.equal(init.signal, signal);
    return Response.json(signedAction);
  });
  assert.deepEqual(await requestOrderBankAction("order-123", selection, signal), signedAction);
});

test("an unavailable bank link keeps the manual action", async (t) => {
  const { signal } = new AbortController();
  t.mock.method(globalThis, "fetch", async () => Response.json({ kind: "manual" }));
  assert.deepEqual(await requestOrderBankAction("order-123", { payerBank: "vcb", platform: "android" }, signal), { kind: "manual" });
});

test("bank app platform detection covers mobile WebViews, iPad, and desktop", () => {
  const desktop = { platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 };
  assert.equal(detectVietQrAppPlatform(desktop), null);
  assert.equal(detectVietQrAppPlatform({ ...desktop, maxTouchPoints: 5 }), "ios");
  assert.equal(detectVietQrAppPlatform({ ...desktop, platform: "iPhone", userAgent: "Zalo WebView" }), "ios");
  assert.equal(detectVietQrAppPlatform({ ...desktop, platform: "Linux armv8l", userAgent: "Mozilla/5.0 (Linux; Android 13; wv)" }), "android");
  assert.equal(detectVietQrAppPlatform({ ...desktop, userAgentData: { platform: "Android" } }), "android");
});
