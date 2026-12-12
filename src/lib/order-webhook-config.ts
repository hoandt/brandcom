import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { encryptSettingsSecret, decryptSettingsSecret } from "@/lib/server-settings-secrets";
import { prisma } from "@/lib/prisma";
import { ORDER_WEBHOOK_SETTINGS_CODE, type OrderWebhookSettings } from "@/lib/order-webhook-settings";
import { parseOrderWebhookUrl, type OrderWebhookDestination } from "@/lib/order-webhook-transport";

type ConfigClient = Pick<Prisma.TransactionClient, "dynamicComponent">;
type SavedOrderWebhook = { url: string; enabled: boolean; secret: string | null; source: OrderWebhookSettings["source"] };

export const orderWebhookSettingsSchema = z.object({
  url: z.string().trim().max(2048),
  enabled: z.boolean(),
  secret: z.string().max(512).optional(),
});

const storedSchema = z.object({ url: z.string(), encryptedSecret: z.string().nullable() });

const secretContext = "auria-order-webhook-settings/v1";

function getSettingsRecord(client: ConfigClient) {
  return client.dynamicComponent.findUnique({
    where: { code: ORDER_WEBHOOK_SETTINGS_CODE },
    select: { content: true, isActive: true, updatedAt: true },
  });
}

function readSettings(record: Awaited<ReturnType<typeof getSettingsRecord>>): SavedOrderWebhook {
  if (record) {
    const saved = storedSchema.safeParse(record.content);
    return {
      source: "admin",
      enabled: record.isActive,
      url: saved.data?.url ?? "",
      secret: saved.data?.encryptedSecret ? decryptSettingsSecret(secretContext, saved.data.encryptedSecret) : null,
    };
  }

  const url = process.env.ORDER_WEBHOOK_URL?.trim() ?? "";
  const secret = process.env.ORDER_WEBHOOK_SECRET || null;
  return { url, secret, enabled: Boolean(secret && parseOrderWebhookUrl(url)), source: url || secret ? "environment" : "none" };
}

function publicSettings(settings: SavedOrderWebhook): OrderWebhookSettings {
  const { url, enabled, secret, source } = settings;
  return { url, enabled, source, hasSecret: Boolean(secret) };
}

export async function loadOrderWebhookSettings() {
  return publicSettings(readSettings(await getSettingsRecord(prisma)));
}

export async function saveOrderWebhookSettings(
  input: z.infer<typeof orderWebhookSettingsSchema>,
): Promise<{ settings: OrderWebhookSettings } | { error: "invalidUrl" | "missingSecret" | "conflict" }> {
  const url = input.url ? parseOrderWebhookUrl(input.url) : null;
  if (!url && (input.url || input.enabled)) return { error: "invalidUrl" } as const;

  const record = await getSettingsRecord(prisma);
  const current = readSettings(record);
  const secret = input.secret?.trim() ? input.secret : current.secret;
  if (input.enabled && !secret) return { error: "missingSecret" } as const;

  const content = { url: url?.href ?? "", encryptedSecret: secret ? encryptSettingsSecret(secretContext, secret) : null };
  if (record) {
    const result = await prisma.dynamicComponent.updateMany({
      where: { code: ORDER_WEBHOOK_SETTINGS_CODE, updatedAt: record.updatedAt },
      data: { content, isActive: input.enabled },
    });
    if (!result.count) return { error: "conflict" } as const;
  } else {
    try {
      await prisma.dynamicComponent.create({
        data: {
          code: ORDER_WEBHOOK_SETTINGS_CODE,
          type: ORDER_WEBHOOK_SETTINGS_CODE,
          name: "Order webhook settings",
          isActive: input.enabled,
          content,
        },
      });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") return { error: "conflict" } as const;
      throw error;
    }
  }

  return { settings: publicSettings({ url: content.url, enabled: input.enabled, secret, source: "admin" }) } as const;
}

export async function getOrderWebhookDestination(client: ConfigClient = prisma, forTest = false): Promise<OrderWebhookDestination | null> {
  const settings = readSettings(await getSettingsRecord(client));
  const url = parseOrderWebhookUrl(settings.url);
  if (!url || !settings.secret || (!forTest && !settings.enabled)) return null;
  return { url, secret: settings.secret };
}
