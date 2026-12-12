import { request } from "node:https";
import type { IncomingMessage } from "node:http";
import { after } from "next/server";
import { z } from "zod";
import type { Order } from "@/generated/prisma/client";
import { brandConfig } from "@/lib/brand-config";
import { prisma } from "@/lib/prisma";
import { decryptSettingsSecret, encryptSettingsSecret } from "@/lib/server-settings-secrets";

const channelCodes = {
  pumble: "order-notifications-pumble",
  telegram: "order-notifications-telegram",
} as const;

export const ORDER_NOTIFICATION_CHANNEL_CODES = Object.values(channelCodes);

export function isOrderNotificationChannelCode(value: unknown) {
  return ORDER_NOTIFICATION_CHANNEL_CODES.some((code) => code === value);
}

const pumbleUrl = z.string().trim().max(1024).regex(
  /^https:\/\/api\.pumble\.com\/workspaces\/[\w-]+\/incomingWebhooks\/postMessage\/[\w-]+$/,
);
const telegramToken = z.string().trim().regex(/^\d{1,20}:[A-Za-z0-9_-]{16,256}$/);
const telegramChatId = z.string().trim().regex(/^(?:-?\d{1,20}|@[A-Za-z0-9_]{1,64})$/);

export const orderNotificationChannelInput = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("pumble"), config: z.object({ webhookUrl: pumbleUrl }).nullable() }),
  z.object({ provider: z.literal("telegram"), config: z.object({ botToken: telegramToken, chatId: telegramChatId }).nullable() }),
]);

export type OrderNotificationChannelInput = z.infer<typeof orderNotificationChannelInput>;
type Provider = keyof typeof channelCodes;
type ChannelStatus = "disconnected" | "configured" | "needsReconnection";
export type OrderNotificationChannelStatus = Record<Provider, ChannelStatus>;

const storedPumbleChannel = z.object({ encryptedCredential: z.string() });
const storedTelegramChannel = storedPumbleChannel.extend({ chatId: telegramChatId });

async function loadOrderNotificationChannels() {
  const rows = await prisma.dynamicComponent.findMany({
    where: { code: { in: ORDER_NOTIFICATION_CHANNEL_CODES }, isActive: true },
    select: { code: true, content: true },
  });
  const pumbleRow = rows.find(({ code }) => code === channelCodes.pumble);
  const telegramRow = rows.find(({ code }) => code === channelCodes.telegram);
  const webhook = storedPumbleChannel.safeParse(pumbleRow?.content);
  const bot = storedTelegramChannel.safeParse(telegramRow?.content);
  const pumble = webhook.success
    ? pumbleUrl.safeParse(decryptSettingsSecret(channelCodes.pumble, webhook.data.encryptedCredential))
    : null;
  const botToken = bot.success
    ? telegramToken.safeParse(decryptSettingsSecret(channelCodes.telegram, bot.data.encryptedCredential))
    : null;
  const telegram = botToken?.success && bot.success ? { botToken: botToken.data, chatId: bot.data.chatId } : null;

  return {
    webhookUrl: pumble?.success ? pumble.data : null,
    telegram,
    status: {
      pumble: pumble?.success ? "configured" : pumbleRow ? "needsReconnection" : "disconnected",
      telegram: telegram ? "configured" : telegramRow ? "needsReconnection" : "disconnected",
    } satisfies OrderNotificationChannelStatus,
  };
}

export async function getOrderNotificationChannelStatus() {
  return (await loadOrderNotificationChannels()).status;
}

export async function saveOrderNotificationChannel(input: OrderNotificationChannelInput) {
  const code = channelCodes[input.provider];
  if (input.config === null) {
    await prisma.dynamicComponent.deleteMany({ where: { code } });
    return;
  }

  const content = input.provider === "pumble"
    ? { encryptedCredential: encryptSettingsSecret(code, input.config.webhookUrl) }
    : { encryptedCredential: encryptSettingsSecret(code, input.config.botToken), chatId: input.config.chatId };
  await prisma.dynamicComponent.upsert({
    where: { code },
    create: { code, type: code, name: `${input.provider} order notifications`, content },
    update: { content, isActive: true },
  });
}

async function sendNotification(provider: Provider, url: string, payload: object) {
  try {
    const body = JSON.stringify(payload);
    // The URL contains a credential. Avoid the full URL recorded by Next.js fetch tracing.
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      const outbound = request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
        signal: AbortSignal.timeout(5_000),
      }, resolve);
      outbound.once("error", reject);
      outbound.end(body);
    });
    const status = response.statusCode ?? 0;
    if (status < 200 || status >= 300) {
      response.destroy();
      console.warn("[ORDER_CHAT] Delivery rejected", provider, status);
      return;
    }
    if (provider === "pumble") {
      response.destroy();
      return;
    }

    let result = "";
    for await (const chunk of response.setEncoding("utf8")) {
      result += chunk;
      if (result.length > 64_000) throw new Error("Unexpected Telegram response size");
    }
    if (JSON.parse(result)?.ok !== true) console.warn("[ORDER_CHAT] Delivery rejected", provider);
  } catch {
    console.warn("[ORDER_CHAT] Delivery failed", provider);
  }
}

export function dispatchNewOrderChatNotifications(
  { id, orderNumber, totalAmount }: Pick<Order, "id" | "orderNumber" | "totalAmount">,
  currency: string,
) {
  try {
    after(async () => {
      try {
        const { webhookUrl, telegram } = await loadOrderNotificationChannels();
        if (!webhookUrl && !telegram) return;

        const amount = new Intl.NumberFormat("vi-VN", { style: "currency", currency }).format(Number(totalAmount));
        const adminUrl = new URL(`/vi/admin/orders/${encodeURIComponent(id)}`, brandConfig.siteUrl);
        const text = `Đơn hàng mới ${orderNumber}\nTổng thanh toán ${amount}\n${adminUrl}`;
        await Promise.all([
          webhookUrl && sendNotification("pumble", webhookUrl, { text }),
          telegram && sendNotification("telegram", `https://api.telegram.org/bot${telegram.botToken}/sendMessage`, {
            chat_id: telegram.chatId,
            text,
            link_preview_options: { is_disabled: true },
          }),
        ]);
      } catch {
        console.error("[ORDER_CHAT] Background dispatch failed");
      }
    });
  } catch {
    console.warn("[ORDER_CHAT] Background dispatch unavailable");
  }
}
