import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/admin-access";
import { isHomepageMediaType, validateHomepageMedia } from "@/lib/homepage-media";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { invalidateDynamicComponentCache } from "@/lib/dynamic-components";
import { revalidatePath } from "next/cache";
import { RELATED_PRODUCTS_TYPE } from "@/lib/related-products";
import { REEL_PREFIX, REEL_TYPE } from "@/lib/reels";
import { PANCAKE_SETTINGS_CODE } from "@/lib/pancake-settings";
import { ORDER_WEBHOOK_SETTINGS_CODE } from "@/lib/order-webhook-settings";
import { isOrderNotificationChannelCode } from "@/lib/order-notification-channels";
import { invalidateStorefrontProductQueries } from "@/lib/storefront-product-cache";
import {
  PRODUCT_PROMOTION_CODE,
  PRODUCT_PROMOTION_NAME,
  validateProductPromotion,
} from "@/lib/product-promotion";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  if (!isAdminEmail((await auth())?.user?.email)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { code } = await params;
    if (code === ORDER_WEBHOOK_SETTINGS_CODE || code === PANCAKE_SETTINGS_CODE || isOrderNotificationChannelCode(code)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const component = await prisma.dynamicComponent.findUnique({
      where: { code },
    });

    if (!component || code.startsWith(REEL_PREFIX)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(component);
  } catch (error) {
    console.error("[GET_COMPONENT_ERROR]", error);
    return NextResponse.json({ error: "Failed to fetch component" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  if (!isAdminEmail((await auth())?.user?.email)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { code } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid component payload" }, { status: 400 });
    }
    const { name, type, content, isActive } = body;
    if (code === PANCAKE_SETTINGS_CODE || type === PANCAKE_SETTINGS_CODE) {
      return NextResponse.json({ error: "Use Integrations settings." }, { status: 400 });
    }
    if (code === ORDER_WEBHOOK_SETTINGS_CODE || type === ORDER_WEBHOOK_SETTINGS_CODE) {
      return NextResponse.json({ error: "Use Webhooks settings." }, { status: 400 });
    }
    if (isOrderNotificationChannelCode(code) || isOrderNotificationChannelCode(type)) {
      return NextResponse.json({ error: "Use Notifications settings." }, { status: 400 });
    }
    if (code.startsWith(REEL_PREFIX) || type === REEL_TYPE) {
      return NextResponse.json({ error: "Use the Reels editor." }, { status: 400 });
    }
    if (code.startsWith(`${RELATED_PRODUCTS_TYPE}:`) || type === RELATED_PRODUCTS_TYPE) {
      return NextResponse.json({ error: "Use the related-products settings in the product editor." }, { status: 400 });
    }
    if ((name !== undefined && (typeof name !== "string" || !name.trim())) ||
        (type !== undefined && (typeof type !== "string" || !type)) ||
        (isActive !== undefined && typeof isActive !== "boolean")) {
      return NextResponse.json({ error: "Invalid component fields" }, { status: 400 });
    }

    if (code === PRODUCT_PROMOTION_CODE) {
      if (type !== undefined && type !== code) {
        return NextResponse.json({ error: "Invalid promotion component type." }, { status: 400 });
      }
      const result = content === undefined ? undefined : validateProductPromotion(content);
      if (result?.error) return NextResponse.json({ error: result.error }, { status: 400 });

      const metadata = {
        type: code,
        ...(name !== undefined && { name }),
        ...(isActive !== undefined && { isActive }),
      };
      const component = result?.content
        ? await prisma.dynamicComponent.upsert({
          where: { code },
          create: {
            code,
            type: code,
            name: name ?? PRODUCT_PROMOTION_NAME,
            content: result.content,
            isActive: isActive ?? false,
          },
          update: { ...metadata, content: result.content },
        })
        : await prisma.dynamicComponent.update({ where: { code }, data: metadata });
      invalidateStorefrontProductQueries();
      revalidatePath("/[locale]/products/[slug]", "page");
      return NextResponse.json(component);
    }

    if (type === PRODUCT_PROMOTION_CODE) {
      return NextResponse.json({ error: "Use the Product Page Promotions component." }, { status: 400 });
    }

    let savedContent = content;
    if (isHomepageMediaType(code) || isHomepageMediaType(type)) {
      const result = validateHomepageMedia(code, type ?? code, content ?? {});
      if (!result.content) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }
      if (content !== undefined) savedContent = result.content;
    }

    const component = await prisma.dynamicComponent.update({
      where: { code },
      data: {
        ...(name !== undefined && { name }),
        ...(type !== undefined && { type }),
        ...(savedContent !== undefined && { content: savedContent }),
        ...(isActive !== undefined && { isActive }),
      },
    });

    invalidateDynamicComponentCache(code);
    revalidatePath("/", "layout");

    return NextResponse.json(component);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    console.error("[UPDATE_COMPONENT_ERROR]", error);
    return NextResponse.json({ error: "Failed to update component" }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  if (!isAdminEmail((await auth())?.user?.email)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { code } = await params;
    if (code === ORDER_WEBHOOK_SETTINGS_CODE) return NextResponse.json({ error: "Use Webhooks settings." }, { status: 405 });
    if (code === PANCAKE_SETTINGS_CODE) return NextResponse.json({ error: "Use Integrations settings." }, { status: 405 });
    if (isOrderNotificationChannelCode(code)) return NextResponse.json({ error: "Use Notifications settings." }, { status: 405 });
    if (code.startsWith(REEL_PREFIX)) {
      return NextResponse.json({ error: "Use the Reels editor." }, { status: 405 });
    }
    if (code.startsWith(`${RELATED_PRODUCTS_TYPE}:`)) {
      return NextResponse.json({ error: "Use the related-products settings in the product editor." }, { status: 405 });
    }
    if (code === PRODUCT_PROMOTION_CODE) {
      return NextResponse.json({ error: "Deactivate Product Page Promotions from its editor." }, { status: 405 });
    }
    await prisma.dynamicComponent.delete({
      where: { code },
    });

    invalidateDynamicComponentCache(code);
    revalidatePath("/", "layout");

    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error("[DELETE_COMPONENT_ERROR]", error);
    return NextResponse.json({ error: "Failed to delete component" }, { status: 500 });
  }
}
