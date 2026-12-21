import "server-only";

import { auth } from "@/auth";
import type { Prisma } from "@/generated/prisma/client";
import { DELETED_ORDER_STATUS } from "@/lib/order-management";
import { prisma } from "@/lib/prisma";

export type StorefrontCustomer = { id: string; email: string | null };

export async function getStorefrontCustomer(): Promise<StorefrontCustomer | null> {
  const id = (await auth())?.user?.id;
  if (!id) return null;
  return prisma.user.findUnique({ where: { id }, select: { id: true, email: true } });
}

export function storefrontOrderWhere({ id, email }: StorefrontCustomer) {
  return {
    NOT: { orderStatus: DELETED_ORDER_STATUS },
    OR: [
      { userId: id },
      ...(email ? [{ userId: null, customerEmail: email }] : []),
    ],
  } satisfies Prisma.OrderWhereInput;
}
