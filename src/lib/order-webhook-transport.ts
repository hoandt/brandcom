import { createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

export type OrderWebhookDestination = { url: URL; secret: string };

export class InvalidWebhookDestination extends Error {}

const localHosts = ["localhost", "127.0.0.1", "::1"];
const reservedIpv4 = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) {
  reservedIpv4.addSubnet(address, prefix);
}

const globalIpv6 = new BlockList();
globalIpv6.addSubnet("2000::", 3, "ipv6");
const reservedIpv6 = new BlockList();
for (const [address, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) {
  reservedIpv6.addSubnet(address, prefix, "ipv6");
}

function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return !reservedIpv4.check(address);
  return family === 6 && globalIpv6.check(address, "ipv6") && !reservedIpv6.check(address, "ipv6");
}

function isLocalTest(protocol: string, hostname: string) {
  return process.env.NODE_ENV !== "production" && protocol === "http:" && localHosts.includes(hostname);
}

export function parseOrderWebhookUrl(value: string) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    if (url.username || url.password || url.hash) return null;
    if (isLocalTest(url.protocol, hostname)) return url;
    if (url.protocol !== "https:" || localHosts.includes(hostname)) return null;
    return isIP(hostname) && !isPublicAddress(hostname) ? null : url;
  } catch {
    return null;
  }
}

function pinnedLookup(local: boolean): LookupFunction {
  return (hostname, options, callback) => {
    void lookup(hostname, { all: true }).then((addresses) => {
      const allowed = local
        ? (address: string) => address === "::1" || address.startsWith("127.")
        : isPublicAddress;
      if (!addresses.length || addresses.some(({ address }) => !allowed(address))) {
        callback(new InvalidWebhookDestination("Webhook destination is not allowed"), "", 0);
        return;
      }
      const destination = addresses.find(({ family }) => family === 4) ?? addresses[0];
      if (options.all) callback(null, [destination]);
      else callback(null, destination.address, destination.family);
    }, (error: NodeJS.ErrnoException) => callback(error, "", 0));
  };
}

export async function sendSignedOrderWebhook(destination: OrderWebhookDestination, event: { id: string; body: string }) {
  const url = parseOrderWebhookUrl(destination.url.href);
  if (!url) throw new InvalidWebhookDestination("Webhook destination is not allowed");

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const digest = createHmac("sha256", destination.secret)
    .update(`${event.id}.${timestamp}.${event.body}`)
    .digest("hex");
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;

  return new Promise<number>((resolve, reject) => {
    const outbound = request(url, {
      method: "POST",
      agent: false,
      lookup: pinnedLookup(url.protocol === "http:"),
      signal: AbortSignal.timeout(8_000),
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(event.body),
        "X-Auria-Webhook-Id": event.id,
        "X-Auria-Webhook-Timestamp": timestamp,
        "X-Auria-Webhook-Signature": `v1=${digest}`,
      },
    }, (response) => {
      if (response.statusCode === undefined) reject(new Error("Missing webhook response status"));
      else resolve(response.statusCode);
      response.destroy();
    });
    outbound.once("error", reject);
    outbound.end(event.body);
  });
}
