import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { allocateCheckoutInventory } from "@/lib/checkout-inventory";
import { DEFAULT_TENANT_ID, getStoreSettings } from "@/lib/store-settings";
import { sendNewOrderNotification } from "@/lib/order-notification";
import { dispatchNewOrderChatNotifications } from "@/lib/order-notification-channels";
import { dispatchPancakeAfterResponse, queuePancakeOrders } from "@/lib/pancake-orders";
import { dispatchOrderWebhooksAfterResponse, enqueueOrderWebhooks } from "@/lib/order-webhooks";
import { AURIA_REPRICED_PRODUCT_SLUGS } from "@/lib/auria-product-offers";
import { getBogoDiscount, isBogoBenefit } from "@/lib/voucher/bogo";
import { getBogoCartEligibility } from "@/lib/voucher/product-scope.server";
import { getAutomaticPaymentBenefit, getAutomaticPaymentDiscount } from "@/lib/voucher/payment-discount";
import {
  getAutomaticShippingBenefit,
  getAutomaticShippingDiscount,
  isInstantShipping,
  matchesShippingCarrier,
} from "@/lib/voucher/shipping-discount";
import { GRAB_CARRIER, isCarrierAvailableForProvince } from "@/lib/shipping/carrier-availability";
import { isCarrierOpenNow } from "@/lib/shipping/carrier-schedule";
import { resolveInstantShippingFee } from "@/lib/shipping/instant-quote.server";
import { getEnabledCarrier, getQuickOrderShippingFee, getSPXParcel, SPX_CARRIER } from "@/lib/shipping/settings";
import { getCheckoutVietQrReference } from "@/lib/checkout-vietqr-reference";
import { getStorefrontCustomer } from "@/lib/storefront-order-access";
import { getVietQrConfig, getVietQrTransferContent, isVietQrPaymentMethod } from "@/lib/vietqr";
import { resumePendingVietQrCheckout } from "@/lib/vietqr-checkout-resume";
import { checkoutReceiptCookie } from "@/lib/checkout-confirmation";
import { swiftHubEnabled } from "@/lib/swifthub-affiliate";
import { swiftHubClickId, swiftHubMerchandise } from "@/lib/swifthub-order";

const checkoutSchema = z.object({
  customerName: z.string().min(1, "Name is required"),
  customerPhone: z.string().min(1, "Phone number is required"),
  customerEmail: z.string().email("Invalid email address").optional().or(z.literal("")),
  address: z.string().min(1, "Address is required"),
  location: z
    .object({
      province: z.any().optional(),
      district: z.any().optional(),
      ward: z.any().optional(),
    })
    .optional(),
  shippingCarrier: z.string().optional(),
  shippingParams: z.record(z.any()).optional(),
  paymentMethod: z.string().min(1, "Payment method is required"),
  quickOrderKey: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  vietQrCheckoutKey: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  resumePendingVietQr: z.boolean().optional(),
  vietQrReportedAmount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  subtotal: z.number().min(0),
  shippingFee: z.number().min(0),
  discount: z.number().min(0).optional().default(0),
  totalAmount: z.number().min(0),
  couponCodes: z.array(z.string()).optional(),
  expectedBogoDiscount: z.number().finite().nonnegative().optional(),
  items: z
    .array(
      z.object({
        variantId: z.string(),
        sku: z.string(),
        productName: z.string(),
        variantName: z.string().optional(),
        price: z.number().min(0),
        quantity: z.number().int().min(1),
      })
    )
    .min(1, "At least one item is required"),
});

const repricedProductSlugs = new Set<string>(AURIA_REPRICED_PRODUCT_SLUGS);

export async function POST(req: Request) {
  try {
    const body = await req.json();

    // Validate the incoming request body
    const validatedData = checkoutSchema.parse(body);
    const { quickOrderKey } = validatedData;
    const couponCodes = validatedData.couponCodes?.map((code) => code.trim().toUpperCase()) ?? [];
    if (couponCodes.length > 3) {
      return NextResponse.json({ success: false, message: "Maximum 3 coupons allowed" }, { status: 400 });
    }
    if (new Set(couponCodes).size !== couponCodes.length) {
      return NextResponse.json({ success: false, message: "The same voucher cannot be applied more than once" }, { status: 400 });
    }

    const cartVariantIds = [...new Set(validatedData.items.map(({ variantId }) => variantId))];
    const now = new Date();
    const activeVoucherFilter = { status: "active", startsAt: { lte: now }, endsAt: { gt: now } };
    const requestedCarrier = validatedData.shippingCarrier?.trim().toLowerCase();
    const requestedGrab = requestedCarrier === GRAB_CARRIER;
    const [cartVariants, user, storeSettings, vouchers, carrierSettings] = await Promise.all([
      prisma.productVariant.findMany({
        where: { id: { in: cartVariantIds } },
        select: {
          id: true, name: true, price: true, productId: true, isActive: true,
          product: { select: { slug: true, status: true } },
        },
      }),
      getStorefrontCustomer(),
      getStoreSettings(),
      prisma.voucher.findMany({
        where: {
          tenantId: DEFAULT_TENANT_ID,
          ...(couponCodes.length ? { OR: [activeVoucherFilter, { code: { in: couponCodes } }] } : activeVoucherFilter),
        },
        select: {
          id: true, code: true, name: true, status: true, startsAt: true, endsAt: true, benefit: true,
          minimumCartSubtotal: true, productIds: true, consumedQuantity: true, totalUsageLimit: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      requestedCarrier && (quickOrderKey || requestedGrab) && isCarrierAvailableForProvince(requestedCarrier, validatedData.location?.province)
        ? getEnabledCarrier(requestedCarrier)
        : null,
    ]);

    if (quickOrderKey && !user) {
      return NextResponse.json({ success: false, code: "UNAUTHORIZED" }, { status: 401 });
    }

    const checkedVariants = cartVariants.filter(({ product }) => quickOrderKey || repricedProductSlugs.has(product.slug));
    if (checkedVariants.length) {
      const prices = Object.fromEntries(checkedVariants.map((variant) => [variant.id, Number(variant.price)]));
      const priceChanged = validatedData.items.some((item) =>
        prices[item.variantId] !== undefined && prices[item.variantId] !== item.price);
      const itemSubtotal = validatedData.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
      if (priceChanged || Math.abs(itemSubtotal - validatedData.subtotal) > 0.001) {
        return NextResponse.json({ success: false, code: "BUNDLE_PRICE_CHANGED", prices }, { status: 409 });
      }
    }

    const vietQr = isVietQrPaymentMethod(validatedData.paymentMethod) && storeSettings.currency === "VND"
      ? getVietQrConfig() : null;
    if (quickOrderKey && isVietQrPaymentMethod(validatedData.paymentMethod) && !vietQr?.configured) {
      return NextResponse.json({ success: false, code: "VIETQR_UNAVAILABLE" }, { status: 409 });
    }

    const checkoutKey = quickOrderKey ?? validatedData.vietQrCheckoutKey;
    const checkoutReference = checkoutKey ? getCheckoutVietQrReference(checkoutKey) : null;
    const vietQrReference = vietQr?.configured ? checkoutReference : null;
    const orderNumber = vietQrReference ?? (quickOrderKey && checkoutReference
      ? `${storeSettings.orderPrefix}-${checkoutReference.slice(2)}`
      : `${storeSettings.orderPrefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
    const transferContent = getVietQrTransferContent(orderNumber);
    const vietQrPayment = vietQr?.configured && transferContent ? { ...vietQr.config, transferContent } : undefined;

    const extractLocationName = (value: unknown) =>
      typeof value === "string"
        ? value.trim()
        : value && typeof value === "object" && "name" in value && typeof (value as { name?: unknown }).name === "string"
          ? ((value as { name: string }).name).trim()
          : "";

    let finalShippingFee = validatedData.shippingFee;
    let resolvedServiceType = carrierSettings?.serviceType;
    if (quickOrderKey || requestedGrab) {
      if (!carrierSettings || !isCarrierOpenNow(carrierSettings.operatingSchedule, now)) {
        return NextResponse.json({ success: false, code: "SHIPPING_CARRIER_UNAVAILABLE" }, { status: 409 });
      }
      const isInstantCarrier = isInstantShipping({
        carrier: carrierSettings.carrier,
        serviceType: carrierSettings.serviceType,
      });
      if (isInstantCarrier) {
        const paramLat = typeof validatedData.shippingParams?.latitude === "number" ? validatedData.shippingParams.latitude : undefined;
        const paramLng = typeof validatedData.shippingParams?.longitude === "number" ? validatedData.shippingParams.longitude : undefined;
        const instantQuote = await resolveInstantShippingFee(
          {
            street: validatedData.address,
            ward: extractLocationName(validatedData.location?.ward),
            province: extractLocationName(validatedData.location?.province),
            cod: validatedData.paymentMethod === "Cash on Delivery" ? validatedData.subtotal : 0,
            latitude: paramLat,
            longitude: paramLng,
          },
          carrierSettings.defaultCodAmount,
        );
        finalShippingFee = instantQuote.fee;
      } else {
        finalShippingFee = quickOrderKey
          ? getQuickOrderShippingFee(carrierSettings, storeSettings.fallbackShippingFee)
          : carrierSettings.defaultCodAmount;
      }
      if (finalShippingFee !== validatedData.shippingFee) {
        return NextResponse.json({ success: false, code: "SHIPPING_RATE_CHANGED" }, { status: 409 });
      }
    } else if (requestedCarrier) {
      const carrierRow = await prisma.carrierSettings.findUnique({
        where: { tenantId_carrier: { tenantId: DEFAULT_TENANT_ID, carrier: requestedCarrier } },
        select: { enabled: true, operatingSchedule: true, serviceType: true },
      });
      if (carrierRow && (!carrierRow.enabled || !isCarrierOpenNow(carrierRow.operatingSchedule, now))) {
        return NextResponse.json({ success: false, code: "SHIPPING_CARRIER_UNAVAILABLE" }, { status: 409 });
      }
      resolvedServiceType = carrierRow?.serviceType;
    }
    const orderCarrier = carrierSettings?.carrier ?? (validatedData.shippingCarrier || "SPX Express");
    const shippingParamServiceType =
      typeof validatedData.shippingParams?.serviceType === "number"
        ? validatedData.shippingParams.serviceType
        : undefined;
    const isInstantOrder = isInstantShipping({
      carrier: orderCarrier,
      serviceType: resolvedServiceType ?? shippingParamServiceType,
    });
    const initialShippingFee = finalShippingFee;
    let finalDiscount = 0;
    let finalTotalAmount = validatedData.subtotal + finalShippingFee;
    const validVoucherIds: string[] = [];
    const voucherCombinationFlags: boolean[] = [];
    let appliedVoucherCode: string | null = null;
    let appliedVoucherName: string | null = null;
    const cartProductIds = new Set(cartVariants.map(({ productId }) => productId));
    const activeVouchers = vouchers.filter((voucher) => voucher.status === "active" && voucher.startsAt <= now && voucher.endsAt > now);

    const bogoOffers = activeVouchers.filter(({ benefit, productIds, totalUsageLimit, consumedQuantity }) =>
      isBogoBenefit(benefit) && productIds.length > 0 && (totalUsageLimit === null || consumedQuantity < totalUsageLimit)
    );
    let bogoDiscount = 0;
    if (bogoOffers.length) {
      const offers = bogoOffers.map((offer) => ({ ...offer, ...getBogoCartEligibility(offer.productIds, cartVariants, offer.benefit) }));
      if (offers.some(({ eligibleVariantIds }) => eligibleVariantIds.length)) {
        const prices = Object.fromEntries(cartVariants.map(({ id, price }) => [id, Number(price)]));
        const items = validatedData.items.map((item) => ({ ...item, price: prices[item.variantId] }));
        const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
        if (!Number.isFinite(subtotal) || Math.abs(subtotal - validatedData.subtotal) > 0.001 ||
          items.some((item, index) => item.price !== validatedData.items[index].price)) {
          return NextResponse.json({ success: false, code: "BUNDLE_PRICE_CHANGED", prices }, { status: 409 });
        }
        bogoDiscount = getBogoDiscount(offers, items, subtotal, now.getTime());
      }
    }
    if (validatedData.expectedBogoDiscount !== undefined && validatedData.expectedBogoDiscount !== bogoDiscount) {
      return NextResponse.json({ success: false, code: "BOGO_OFFER_CHANGED" }, { status: 409 });
    }
    finalDiscount = bogoDiscount;

    // Validate vouchers (created via /admin/discounts) if provided
    if (couponCodes.length > 0) {
      const vouchersByCode = new Map(vouchers.map((voucher) => [voucher.code, voucher]));
      for (const code of couponCodes) {
        const voucher = vouchersByCode.get(code);
        if (
          !voucher ||
          isBogoBenefit(voucher.benefit) ||
          getAutomaticShippingBenefit(voucher.benefit) ||
          voucher.status !== "active" ||
          now < voucher.startsAt ||
          now > voucher.endsAt ||
          (voucher.totalUsageLimit !== null && voucher.consumedQuantity >= voucher.totalUsageLimit) ||
          (voucher.minimumCartSubtotal !== null && validatedData.subtotal < voucher.minimumCartSubtotal)
        ) {
          return NextResponse.json({ success: false, message: `Invalid or expired coupon: ${code}` }, { status: 400 });
        }

        if (voucher.productIds.length && !voucher.productIds.some((id) => cartProductIds.has(id))) {
          return NextResponse.json(
            { success: false, message: `Coupon does not apply to items in your cart: ${code}` },
            { status: 400 }
          );
        }

        validVoucherIds.push(voucher.id);
        appliedVoucherCode = voucher.code;
        appliedVoucherName = voucher.name;

        const benefit = voucher.benefit as {
          scope: "cart" | "shipping";
          type: "fixed_amount" | "percentage" | "free_shipping" | "flat_rate";
          carrier?: string;
          value?: number;
          maxDiscountAmount?: number;
          canCombine?: boolean;
        };
        voucherCombinationFlags.push(benefit.canCombine === true);

        if (benefit.scope === "cart") {
          if (benefit.type === "fixed_amount") {
            finalDiscount += Math.min(benefit.value ?? 0, validatedData.subtotal);
          } else if (benefit.type === "percentage") {
            let disc = validatedData.subtotal * ((benefit.value ?? 0) / 100);
            if (benefit.maxDiscountAmount) disc = Math.min(disc, benefit.maxDiscountAmount);
            finalDiscount += disc;
          }
        } else if (benefit.scope === "shipping") {
          if (
            !matchesShippingCarrier(
              { type: benefit.type as "fixed_amount" | "free_shipping" | "flat_rate", carrier: benefit.carrier },
              { carrier: orderCarrier, serviceType: resolvedServiceType ?? shippingParamServiceType, isInstant: isInstantOrder },
            )
          ) {
            return NextResponse.json(
              { success: false, message: "This shipping voucher does not apply to the selected delivery method" },
              { status: 400 }
            );
          }
          if (benefit.type === "free_shipping") {
            finalShippingFee = 0;
          } else if (benefit.type === "flat_rate") {
            finalShippingFee = Math.min(finalShippingFee, Math.max(0, benefit.value ?? 0));
          } else if (benefit.type === "fixed_amount") {
            finalShippingFee = Math.max(0, finalShippingFee - (benefit.value ?? 0));
          }
        }
      }

      if (
        couponCodes.length > 1 &&
        voucherCombinationFlags.some((canCombine) => !canCombine)
      ) {
        return NextResponse.json(
          {
            success: false,
            message: "One or more selected vouchers cannot be combined",
          },
          { status: 400 }
        );
      }

      // Cap discount to subtotal
      if (finalDiscount > validatedData.subtotal) finalDiscount = validatedData.subtotal;
    }

    // Apply automatic shipping discounts created via /admin/discounts (scope: "shipping", isAutomatic: true)
    const shippingOffers = activeVouchers.filter((voucher) =>
      (voucher.totalUsageLimit === null || voucher.consumedQuantity < voucher.totalUsageLimit)
      && getAutomaticShippingBenefit(voucher.benefit)
    );
    const eligibleShippingOffers = shippingOffers.filter(({ productIds }) =>
      !productIds.length || productIds.some((id) => cartProductIds.has(id))
    );
    const automaticShipping = getAutomaticShippingDiscount(eligibleShippingOffers, {
      subtotal: validatedData.subtotal,
      shippingFee: finalShippingFee,
      carrier: orderCarrier,
      serviceType: resolvedServiceType ?? shippingParamServiceType,
      isInstant: isInstantOrder,
      now: now.getTime(),
    });
    if (automaticShipping.discount > 0) {
      finalShippingFee = Math.max(0, finalShippingFee - automaticShipping.discount);
    }

    // Apply automatic payment method discounts created via /admin/discounts (scope: "payment")
    const isCod = validatedData.paymentMethod === "Cash on Delivery" || validatedData.paymentMethod === "COD";
    const paymentOffers = activeVouchers.filter((voucher) =>
      (voucher.totalUsageLimit === null || voucher.consumedQuantity < voucher.totalUsageLimit)
      && getAutomaticPaymentBenefit(voucher.benefit)
    );
    const eligiblePaymentOffers = paymentOffers.filter(({ productIds }) =>
      !productIds.length || productIds.some((id) => cartProductIds.has(id))
    );
    finalDiscount += getAutomaticPaymentDiscount(eligiblePaymentOffers, {
      method: isCod ? "cod" : "online",
      subtotal: validatedData.subtotal,
      remainingSubtotal: validatedData.subtotal - finalDiscount,
    });

    if (finalDiscount > validatedData.subtotal) finalDiscount = validatedData.subtotal;

    finalTotalAmount = validatedData.subtotal + finalShippingFee - finalDiscount;
    if (finalTotalAmount < 0) finalTotalAmount = 0;
    if (quickOrderKey && Math.abs(finalTotalAmount - validatedData.totalAmount) > 0.001) {
      return NextResponse.json({ success: false, code: "CHECKOUT_TOTAL_CHANGED" }, { status: 409 });
    }
    const reportTransfer = Boolean(user && vietQrReference && validatedData.vietQrReportedAmount === finalTotalAmount);

    const variantNames = new Map(cartVariants.map(({ id, name }) => [id, name]));
    for (const variantId of cartVariantIds) {
      if (!variantNames.has(variantId)) throw new Error(`Variant not found: ${variantId}`);
    }

    // These checkout flows display their QR only after an order has been saved.
    const canResume = (quickOrderKey || validatedData.resumePendingVietQr) &&
      !couponCodes.length && validatedData.vietQrReportedAmount === undefined && finalTotalAmount > 0;

    const { order, webhookEventIds, created, resumed } = await prisma.$transaction(async (tx) => {
      if (vietQrReference || quickOrderKey) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${orderNumber}, 0))`;
        const select = { id: true, orderNumber: true, userId: true, customerPhone: true } as const;
        const byNumber = await tx.order.findUnique({ where: { orderNumber }, select });
        const attempt = vietQrReference && !byNumber ? await tx.vietQrCheckoutAttempt.findUnique({
          where: { reference: vietQrReference }, select: { order: { select } },
        }) : null;
        const existing = byNumber ?? attempt?.order;
        if (existing) {
          if (existing.userId !== (user?.id ?? null) || existing.customerPhone !== validatedData.customerPhone) {
            throw new Error("Checkout is already linked to another order");
          }
          return { order: existing, webhookEventIds: [], created: false as const, resumed: Boolean(attempt) };
        }
      }

      const locationName = (val: unknown) =>
        typeof val === "string"
          ? val.trim()
          : (val as { name?: unknown } | null | undefined)?.name &&
              typeof (val as { name: string }).name === "string"
            ? (val as { name: string }).name.trim()
            : null;

      const province = locationName(validatedData.location?.province);
      const district = locationName(validatedData.location?.district);
      const ward = locationName(validatedData.location?.ward);
      const defaultShippingParams = {
        carrier: orderCarrier,
        location: validatedData.location,
        address: validatedData.address,
        province,
        district,
        ward,
        recipient: {
          name: validatedData.customerName,
          phone: validatedData.customerPhone,
        },
        paymentMethod: validatedData.paymentMethod,
        isCod: validatedData.paymentMethod === "Cash on Delivery",
        codAmount: finalTotalAmount,
      };
      const shippingParams = {
        ...(validatedData.shippingParams || defaultShippingParams),
        ...(carrierSettings && { carrier: orderCarrier, serviceType: carrierSettings.serviceType }),
        ...(quickOrderKey && carrierSettings?.carrier === SPX_CARRIER && {
          parcel: getSPXParcel(carrierSettings, validatedData.items.reduce((quantity, item) => quantity + item.quantity, 0)),
        }),
      };
      const orderData = {
        orderNumber,
        userId: user?.id,
        customerName: validatedData.customerName,
        customerPhone: validatedData.customerPhone,
        customerEmail: validatedData.customerEmail,
        address: validatedData.address,
        province,
        district,
        ward,
        shippingCarrier: orderCarrier,
        shippingParams,
        subtotal: validatedData.subtotal,
        shippingFee: finalShippingFee,
        discount: finalDiscount,
        totalAmount: finalTotalAmount,
        paymentMethod: validatedData.paymentMethod,
        paymentStatus: "PENDING",
        orderStatus: "PROCESSING",
        vietQrPayment,
        ...(reportTransfer && { vietQrTransferReport: { create: {} } }),
        voucherCode: appliedVoucherCode,
        voucherName: appliedVoucherName,
        cartDiscount: finalDiscount,
        shippingDiscount: Math.max(0, initialShippingFee - finalShippingFee),
      };

      if (canResume && user && vietQrReference && vietQrPayment) {
        const existing = await resumePendingVietQrCheckout(tx, {
          ...orderData, userId: user.id, vietQrPayment,
        }, validatedData.items);
        if (existing) return { order: existing, webhookEventIds: [], created: false as const, resumed: true };
      }

      const itemAllocations = await allocateCheckoutInventory(tx, validatedData.items, variantNames);
      const newOrder = await tx.order.create({ data: orderData });

      // Assign line IDs up front so bulk allocations also work for repeated variants.
      const itemData = validatedData.items.map((item, index) => ({
        ...item,
        orderId: newOrder.id,
        id: `${newOrder.id}-${String(index + 1).padStart(6, "0")}`,
      }));
      const orderItems = await tx.orderItem.createManyAndReturn({
        data: itemData,
        select: { id: true, sku: true, quantity: true, price: true },
      });
      const clickId = swiftHubEnabled && storeSettings.currency === "VND" && swiftHubClickId(req.headers.get("cookie"));
      if (clickId) {
        const lines = swiftHubMerchandise(itemData, newOrder.subtotal, newOrder.discount);
        await tx.swiftHubOrderAttribution.create({
          data: { orderId: newOrder.id, affiliateClickId: clickId,
            ...(lines && { items: lines, grossVnd: BigInt(lines.reduce((sum, line) => sum + line.lineTotalVnd, 0)) }) },
        });
      }
      await tx.orderItemInventoryAllocation.createMany({
        data: itemData.flatMap((item, index) => itemAllocations[index].map((allocation) => ({
          ...allocation,
          orderItemId: item.id,
        }))),
      });

      // Increment voucher usage in the same transaction.
      if (validVoucherIds.length > 0) {
        await tx.voucher.updateMany({
          where: { id: { in: validVoucherIds } },
          data: { consumedQuantity: { increment: 1 } },
        });
      }

      await queuePancakeOrders(tx, [newOrder.id], true);
      const webhookEventIds = await enqueueOrderWebhooks(tx, newOrder, {
        currency: storeSettings.currency,
        items: orderItems.sort((a, b) => a.id.localeCompare(b.id)),
      });
      return { order: newOrder, webhookEventIds, created: true as const, resumed: false };
    });

    if (created) {
      dispatchOrderWebhooksAfterResponse(webhookEventIds);
      dispatchPancakeAfterResponse([order.id]);
      dispatchNewOrderChatNotifications(order, storeSettings.currency);

      // Send email notification asynchronously without blocking customer response
      sendNewOrderNotification(order.id, storeSettings.currency).catch((err) =>
        console.error("[ORDER_EMAIL] Async notification error:", err)
      );
    }

    const response = NextResponse.json({ success: true, orderId: order.id, orderNumber: order.orderNumber, ...(resumed && { resumed }) }, {
      status: created ? 201 : 200,
    });
    if (created && swiftHubEnabled) {
      response.cookies.set(checkoutReceiptCookie(order.id), order.orderNumber, {
        path: "/", maxAge: 300, httpOnly: true, sameSite: "lax",
        secure: process.env.NODE_ENV === "production" || new URL(req.url).protocol === "https:",
      });
    }
    return response;
  } catch (error: unknown) {
    console.error("Checkout Error:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ success: false, errors: error.errors }, { status: 400 });
    }
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : "Internal Server Error" },
      { status: 400 }
    );
  }
}
