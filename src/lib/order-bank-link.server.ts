import "server-only";

import { CassoDeeplinkError } from "@/lib/casso-deeplink";
import { getCassoOrderBankAction } from "@/lib/casso-vietqr.server";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { prisma } from "@/lib/prisma";
import { buildVietQrPayload, getVietQrOrderPayment, isVietQrPaymentMethod } from "@/lib/vietqr";
import type { BankAction, VietQrAppPlatform } from "@/lib/vietqr-bank-apps";
import { getVietQrTransferReports } from "@/lib/vietqr-transfer-reports";

type OrderPaymentRequest = { orderId: string; email: string; expectedAmount?: number };
type OrderPaymentError = { error: string; status: 404 | 409 };
type OrderPayment = { payment: ReturnType<typeof getVietQrOrderPayment> } | OrderPaymentError;
type Result = { action: BankAction } | OrderPaymentError | { error: string; status: 429 };

// The ACB demo and QRViet's MB registry publish these Android launch targets.
const androidLaunchLinks = new Map([
  ["acb", "intent://#Intent;scheme=acbone;package=mobile.acb.com.vn;end"],
  ["mb", "intent://#Intent;scheme=mbbank;package=com.mbmobile;end"],
]);

export async function getCheckoutBankPayment({ orderId, email, expectedAmount }: OrderPaymentRequest): Promise<OrderPayment> {
  const order = await prisma.order.findUnique({
    where: {
      id: orderId,
      orderStatus: { not: DELETED_ORDER_STATUS },
      OR: [{ user: { is: { email } } }, { customerEmail: email }],
    },
    select: { orderNumber: true, totalAmount: true, paymentMethod: true, paymentStatus: true, orderStatus: true, vietQrPayment: true },
  });

  if (!order) return { error: "ORDER_NOT_FOUND", status: 404 };
  if (!isVietQrPaymentMethod(order.paymentMethod) || order.paymentStatus !== "PENDING" || order.orderStatus === "CANCELLED" ||
      (await getVietQrTransferReports([orderId])).has(orderId)) {
    return { error: "ORDER_NOT_PAYABLE", status: 409 };
  }
  if (expectedAmount !== undefined && !order.totalAmount.equals(expectedAmount)) {
    return { error: "AMOUNT_CHANGED", status: 409 };
  }

  const payment = order.vietQrPayment == null ? null : getVietQrOrderPayment(order);
  return { payment: payment && order.totalAmount.equals(payment.amount) ? payment : null };
}

export async function resolveOrderBankAction({ payerBank, platform, origin, ...order }: OrderPaymentRequest & {
  payerBank: string;
  platform: VietQrAppPlatform;
  origin: string;
}): Promise<Result> {
  const result = await getCheckoutBankPayment(order);
  if ("error" in result) return result;

  const appId = payerBank.toLowerCase();
  const { payment } = result;
  if (payment) {
    const { recipient, amount } = payment;
    const note = recipient.transferContent;
    if (appId === "mb" && platform === "ios") {
      // QRViet documents this unsigned iOS handoff for MB Bank using the order's VietQR payload.
      const payload = buildVietQrPayload(recipient, amount, note);
      return { action: { kind: "prefilled", href: `mbbank://applink?qrContent=${encodeURIComponent(payload)}` } };
    }

    try {
      const action = await getCassoOrderBankAction({ appId, platform, recipient, amount, note }, origin);
      if (action.kind !== "manual") return { action };
    } catch (error) {
      if (error instanceof CassoDeeplinkError && error.status === 429) {
        return { error: error.code === "rate_limited" ? "CASSO_DEEPLINK_RATE_LIMIT" : "CASSO_DEEPLINK_LIMIT", status: 429 };
      }
      // A verified app launch or transfer instructions remain available during provider errors.
    }
  }

  const launch = platform === "android" ? androidLaunchLinks.get(appId) : undefined;
  if (launch) return { action: { kind: "launch_only", href: launch } };
  return { action: { kind: "manual" } };
}
