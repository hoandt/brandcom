import { z } from "zod";
import type { AddressPayload } from "@/components/checkout/address-book-modal";

const keySchema = z.string().regex(/^[a-f0-9]{32}$/);
const paymentSchema = z.enum(["Cash on Delivery", "VNPAY"]);
const deliveryAddressSchema = z.object({
  name: z.string(),
  phone: z.string(),
  address: z.string(),
  provinceId: z.string(),
  provinceName: z.string(),
  districtId: z.string(),
  districtName: z.string(),
  wardId: z.string(),
  wardName: z.string(),
  latitude: z.number().finite().min(-90).max(90).nullable().optional(),
  longitude: z.number().finite().min(-180).max(180).nullable().optional(),
  isDefault: z.boolean(),
});
const selectionSchema = z.object({
  orderKey: keySchema,
  productSlug: z.string(),
  variantId: z.string(),
  quantity: z.number().int().positive(),
  address: deliveryAddressSchema,
  carrierId: z.string(),
  paymentMethod: paymentSchema,
  currency: z.string(),
  subtotal: z.number().nonnegative(),
  shippingFee: z.number().nonnegative(),
  total: z.number().nonnegative(),
});
const confirmationSchema = selectionSchema.extend({ id: keySchema, expiresAt: z.number() });

export type QuickOrderPayment = z.infer<typeof paymentSchema>;
export type QuickOrderSelection = z.infer<typeof selectionSchema>;
export type QuickOrderConfirmation = z.infer<typeof confirmationSchema>;

const storageKey = "auria-quick-order-confirmation";
const addressStorageKey = "auria-quick-order-address";
let pendingConfirmation: QuickOrderConfirmation | undefined;

export function readQuickOrderAddress() {
  try {
    const stored = localStorage.getItem(addressStorageKey);
    if (stored) return deliveryAddressSchema.safeParse(JSON.parse(stored)).data;
  } catch {
    return undefined;
  }
}

export function saveQuickOrderAddress(address: AddressPayload) {
  const result = deliveryAddressSchema.safeParse(address);
  if (!result.success) return;

  try {
    localStorage.setItem(addressStorageKey, JSON.stringify(result.data));
  } catch {
    // The current form still holds the address if browser storage is unavailable.
  }
}

export function createQuickOrderKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function storeConfirmation(confirmation: QuickOrderConfirmation | undefined) {
  pendingConfirmation = confirmation;
  try {
    if (confirmation) sessionStorage.setItem(storageKey, JSON.stringify(confirmation));
    else sessionStorage.removeItem(storageKey);
  } catch {
    // Client-side sign-in navigation can use the in-memory draft.
  }
}

function getConfirmation() {
  let confirmation = pendingConfirmation;
  if (!confirmation) {
    try {
      const stored = sessionStorage.getItem(storageKey);
      if (stored) confirmation = confirmationSchema.safeParse(JSON.parse(stored)).data;
    } catch {
      return;
    }
  }
  if (confirmation && confirmation.expiresAt <= Date.now()) {
    storeConfirmation(undefined);
    return;
  }
  return confirmation;
}

export function saveQuickOrderConfirmation(selection: QuickOrderSelection) {
  const result = selectionSchema.safeParse(selection);
  if (!result.success) return undefined;

  const confirmation = {
    ...result.data,
    id: createQuickOrderKey(),
    expiresAt: Date.now() + 15 * 60_000,
  };
  storeConfirmation(confirmation);
  return confirmation.id;
}

export function readQuickOrderConfirmation(id: string) {
  const confirmation = getConfirmation();
  return confirmation?.id === id ? confirmation : undefined;
}

export function clearQuickOrderConfirmation(orderKey: string) {
  if (getConfirmation()?.orderKey === orderKey) storeConfirmation(undefined);
}
