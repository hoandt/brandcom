import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";
import {
  localeToAppleMapLang,
  parseStaticMapParams,
  signAppleMapSnapshotUrl,
} from "../src/lib/apple-map-snapshot.server";

test("parseStaticMapParams validates coordinates, clamps dimensions/zoom, and allowlists lang", () => {
  assert.equal(parseStaticMapParams(new URLSearchParams()), null);
  assert.equal(parseStaticMapParams(new URLSearchParams({ lat: "95", lng: "106.7" })), null);
  assert.equal(parseStaticMapParams(new URLSearchParams({ lat: "10.8", lng: "200" })), null);
  assert.equal(parseStaticMapParams(new URLSearchParams({ lat: "abc", lng: "106.7" })), null);

  const parsed = parseStaticMapParams(
    new URLSearchParams({
      lat: "10.84112345",
      lng: "106.71078912",
      w: "9999",
      h: "50",
      z: "30",
      lang: "fr-FR",
    }),
  );
  assert.deepEqual(parsed, {
    lat: 10.84112,
    lng: 106.71079,
    width: 640,
    height: 100,
    zoom: 19,
    lang: "vi-VN",
  });

  const thai = parseStaticMapParams(
    new URLSearchParams({
      lat: "13.7563",
      lng: "100.5018",
      lang: "th-TH",
    }),
  );
  assert.equal(thai?.lang, "th-TH");
  assert.equal(localeToAppleMapLang("vi"), "vi-VN");
  assert.equal(localeToAppleMapLang("th"), "th-TH");
  assert.equal(localeToAppleMapLang("en"), "en-US");
});

test("signAppleMapSnapshotUrl appends a valid ES256 signature as the final query parameter", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  const url = signAppleMapSnapshotUrl(
    {
      lat: 10.8411,
      lng: 106.7107,
      width: 640,
      height: 160,
      zoom: 16,
      lang: "vi-VN",
    },
    {
      teamId: "ABCDE12345",
      keyId: "KEY1234567",
      privateKeyPem,
    },
  );

  assert.ok(url.startsWith("https://snapshot.apple-mapkit.com/api/v1/snapshot?"));
  const sigMarker = "&signature=";
  const sigIndex = url.lastIndexOf(sigMarker);
  assert.ok(sigIndex > 0);
  const signature = url.slice(sigIndex + sigMarker.length);
  assert.ok(!signature.includes("&"), "signature must be the final query parameter");

  const signedPath = url.slice("https://snapshot.apple-mapkit.com".length, sigIndex);
  const isValid = verify(
    "sha256",
    Buffer.from(signedPath),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(signature, "base64url"),
  );
  assert.equal(isValid, true);
});
