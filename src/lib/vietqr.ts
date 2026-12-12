import { findBank, generateQR, genQRText } from "vietqr";
import { z } from "zod";

const vietQrConfigSchema = z.object({
  bankBin: z.string().regex(/^\d{6}$/),
  accountNumber: z.string().regex(/^[A-Za-z0-9]{3,25}$/),
  accountName: z.string().regex(/^[A-Z ]{5,50}$/),
});
const orderRecipientSchema = vietQrConfigSchema.extend({
  transferContent: z.string().regex(/^[A-Za-z0-9]{1,50}$/),
});

export type VietQrConfig = z.infer<typeof vietQrConfigSchema>;

export interface VietQrPaymentDetails {
  imageUrl: string;
  qrPayload: string;
  bankName: string | null;
  bankCode: string | null;
  accountNumber: string;
  accountName: string;
  amount: number;
  transferContent: string;
}

type VietQrConfigResult =
  | { configured: true; config: VietQrConfig }
  | { configured: false; reason: "MISSING" | "INVALID" };

export function getVietQrConfig(): VietQrConfigResult {
  const bankBin = process.env.VIETQR_BANK_BIN?.trim() ?? "";
  const accountNumber = process.env.VIETQR_ACCOUNT_NUMBER?.trim() ?? "";
  const accountName = (process.env.VIETQR_ACCOUNT_NAME?.trim() ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

  if (!bankBin || !accountNumber || !accountName) {
    return { configured: false, reason: "MISSING" };
  }

  const config = vietQrConfigSchema.safeParse({ bankBin, accountNumber, accountName });
  return config.success ? { configured: true, config: config.data } : { configured: false, reason: "INVALID" };
}

export function isVietQrPaymentMethod(paymentMethod: string) {
  return paymentMethod === "VNPAY" || paymentMethod === "VIETQR";
}

export function getVietQrTransferContent(orderNumber: string) {
  return orderNumber
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(0, 50);
}

type VietQrOrder = { orderNumber: string; totalAmount: unknown; vietQrPayment?: unknown };

export function getVietQrOrderRecipient(order: Pick<VietQrOrder, "orderNumber" | "vietQrPayment">) {
  if (order.vietQrPayment != null) return orderRecipientSchema.safeParse(order.vietQrPayment).data ?? null;

  // Orders created before recipient details were saved used the store's VietQR configuration.
  const result = getVietQrConfig();
  const transferContent = getVietQrTransferContent(order.orderNumber);
  return result.configured && transferContent ? { ...result.config, transferContent } : null;
}

export function getVietQrOrderPayment(order: VietQrOrder) {
  const recipient = getVietQrOrderRecipient(order);
  const amount = Number(order.totalAmount);
  return recipient && Number.isSafeInteger(amount) && amount > 0 ? { recipient, amount } : null;
}

export function createVietQrPaymentDetails(
  config: VietQrConfig,
  imageUrl: string,
  amount: number,
  transferContent: string,
): VietQrPaymentDetails {
  const bank = findBank(config.bankBin);
  return {
    imageUrl,
    qrPayload: buildVietQrPayload(config, amount, transferContent),
    bankName: bank?.shortName ?? config.bankBin,
    bankCode: bank?.code.toLowerCase() ?? null,
    accountNumber: config.accountNumber,
    accountName: config.accountName,
    amount,
    transferContent,
  };
}

export function buildVietQrPayload(config: VietQrConfig, amount: number, transferContent: string) {
  return genQRText({
    acqId: config.bankBin,
    accountNo: config.accountNumber,
    amount,
    addInfo: transferContent,
  });
}

export function getVietQrPaymentDetails(
  order: VietQrOrder & { id: string },
): VietQrPaymentDetails | null {
  const payment = getVietQrOrderPayment(order);
  if (!payment) return null;

  return createVietQrPaymentDetails(
    payment.recipient,
    `/api/orders/${encodeURIComponent(order.id)}/vietqr`,
    payment.amount,
    payment.recipient.transferContent,
  );
}

type VietQrImageInput = {
  config: VietQrConfig;
  amount: number;
} & ({ orderNumber: string } | { transferContent: string });

async function generateVietQrImage(input: VietQrImageInput, media: "png" | "svg") {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new Error("VietQR amount must be a positive whole VND amount");
  }

  const transferContent = "transferContent" in input ? input.transferContent : getVietQrTransferContent(input.orderNumber);
  if (!transferContent) throw new Error("VietQR transfer content is empty");

  const result = await generateQR({
    acqId: input.config.bankBin,
    accountNo: input.config.accountNumber,
    accountName: input.config.accountName,
    amount: input.amount,
    addInfo: transferContent,
    template: "qr_only",
    media,
  });
  const dataUrl = result.data?.qrDataURL;
  const prefix = media === "svg" ? "data:image/svg+xml;base64," : "data:image/png;base64,";

  if (result.code !== "00" || !dataUrl?.startsWith(prefix)) {
    throw new Error(`VietQR generation failed with code ${result.code}`);
  }

  return Buffer.from(dataUrl.slice(prefix.length), "base64");
}

export function generateVietQrPng(input: VietQrImageInput) {
  return generateVietQrImage(input, "png");
}

export function generateVietQrSvg(input: VietQrImageInput) {
  return generateVietQrImage(input, "svg");
}
