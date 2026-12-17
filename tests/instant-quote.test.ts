import test from "node:test";
import assert from "node:assert/strict";
import {
  clearInstantQuoteCache,
  fetchInstantShippingQuote,
  InstantQuoteError,
  normalizeInstantQuotePayload,
} from "../src/lib/shipping/instant-quote.server";

const TEST_ORIGIN = {
  address: "32 Phan Thuc Duyen, Phường Tân Sơn, Thành Phố Hồ Chí Minh",
  cityCode: "SGN",
  coordinates: { latitude: 10.805878139653768, longitude: 106.65629720244033 },
};

test("normalizeInstantQuotePayload parses Grab quotes[] response", () => {
  const result = normalizeInstantQuotePayload({
    quotes: [
      {
        service: { id: 0, type: "INSTANT", name: "GrabExpress" },
        currency: { code: "VND", symbol: "₫", exponent: 0 },
        amount: 42000,
        distance: 6301,
        corrupted: false,
      },
      {
        service: { id: 1, type: "CORRUPT", name: "Bad" },
        amount: 1000,
        corrupted: true,
      },
    ],
  });

  assert.equal(result.ok, true);
  assert.equal(result.currency, "VND");
  assert.equal(result.cheapestFee, 42000);
  assert.deepEqual(result.options, [
    { service: "INSTANT", label: "GrabExpress", fee: 42000, distance: 6301 },
  ]);
});

test("fetchInstantShippingQuote sends small-package Grab payload using provided coordinates and caches", async () => {
  clearInstantQuoteCache();
  let calls = 0;
  let sentBody: Record<string, unknown> = {};

  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    calls += 1;
    sentBody = JSON.parse(String(init?.body));
    return new Response(
      JSON.stringify({
        quotes: [
          {
            service: { id: 0, type: "INSTANT", name: "GrabExpress" },
            amount: 42000,
            distance: 6301,
            corrupted: false,
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as typeof fetch;

  const input = {
    street: "137 Nguyễn Thị Nhung",
    ward: "Phường Hiệp Bình Phước",
    province: "Thành Phố Hồ Chí Minh",
    cod: 199000,
    latitude: 10.84505,
    longitude: 106.718224,
  };

  const first = await fetchInstantShippingQuote(input, {
    endpointUrl: "https://quote-upstream.example/grab",
    fetchImpl: mockFetch,
    origin: TEST_ORIGIN,
  });
  const second = await fetchInstantShippingQuote(input, {
    endpointUrl: "https://quote-upstream.example/grab",
    fetchImpl: mockFetch,
    origin: TEST_ORIGIN,
  });

  assert.equal(calls, 1);
  assert.equal(sentBody.serviceType, "INSTANT");
  assert.equal(sentBody.vehicleType, "BIKE");
  assert.equal(sentBody.paymentMethod, "CASHLESS");
  assert.equal(first.cheapestFee, 42000);
  assert.deepEqual(second, first);
});

test("fetchInstantShippingQuote geocodes via Apple Maps when coordinates are omitted", async () => {
  clearInstantQuoteCache();
  let geocodedQuery = "";
  let sentDestination: Record<string, unknown> | undefined;

  const mockGeocode = async (query: string) => {
    geocodedQuery = query;
    return { lat: 10.8012, lng: 106.7115 };
  };
  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { destination?: Record<string, unknown> };
    sentDestination = body.destination;
    return new Response(
      JSON.stringify({
        quotes: [{ service: { type: "INSTANT", name: "GrabExpress" }, amount: 55000, corrupted: false }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as typeof fetch;

  const result = await fetchInstantShippingQuote(
    {
      street: "607 Xô Viết Nghệ Tĩnh",
      ward: "Phường 26",
      province: "Thành Phố Hồ Chí Minh",
      cod: 0,
    },
    {
      endpointUrl: "https://quote-upstream.example/grab",
      fetchImpl: mockFetch,
      geocodeImpl: mockGeocode,
      origin: TEST_ORIGIN,
    },
  );

  assert.equal(geocodedQuery, "607 Xô Viết Nghệ Tĩnh, Phường 26, Thành Phố Hồ Chí Minh");
  assert.deepEqual(sentDestination?.coordinates, { latitude: 10.8012, longitude: 106.7115 });
  assert.equal(result.cheapestFee, 55000);
});

test("fetchInstantShippingQuote sanitizes upstream failures without leaking host", async () => {
  clearInstantQuoteCache();
  const failingFetch = (async () => {
    throw new Error("ECONNREFUSED secret-upstream.example");
  }) as typeof fetch;

  await assert.rejects(
    () =>
      fetchInstantShippingQuote(
        {
          street: "607 XVNT",
          ward: "Bình Thạnh",
          province: "Hồ Chí Minh",
          cod: 0,
          latitude: 10.8012,
          longitude: 106.7115,
        },
        { endpointUrl: "https://secret-upstream.example/grab", fetchImpl: failingFetch, origin: TEST_ORIGIN, skipCache: true },
      ),
    (error: unknown) => {
      assert.ok(error instanceof InstantQuoteError);
      assert.equal(error.status, 503);
      assert.ok(!error.message.includes("secret-upstream"));
      return true;
    },
  );
});
