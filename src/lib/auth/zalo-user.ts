import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatVietnamesePhone } from "@/lib/auth/phone-otp";
import { zaloOAuthProviderId } from "@/lib/auth/zalo-oauth";

function getFrontendHostname() {
  const configuredUrl =
    process.env.FRONTEND_URL ||
    process.env.AUTH_URL ||
    process.env.NEXTAUTH_URL ||
    (process.env.NODE_ENV !== "production" ? "http://localhost:3000" : null);

  if (!configuredUrl) {
    throw new Error("FRONTEND_URL is required for Zalo user identities");
  }

  try {
    const url = new URL(
      configuredUrl.includes("://")
        ? configuredUrl
        : `https://${configuredUrl}`,
    );
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    throw new Error("FRONTEND_URL is invalid");
  }
}

export function getZaloUserIdentity(phone: string) {
  const displayPhone = formatVietnamesePhone(phone);

  return {
    name: displayPhone,
    email: `${phone}.zalo@${getFrontendHostname()}`,
  };
}

export async function findOrCreateZaloUser(phone: string) {
  const identity = getZaloUserIdentity(phone);

  return prisma.$transaction(async (tx) => {
    const existingByPhone = await tx.user.findUnique({ where: { phone } });

    if (existingByPhone) {
      const name = existingByPhone.name || identity.name;
      const email = existingByPhone.email || identity.email;

      if (name === existingByPhone.name && email === existingByPhone.email) {
        return existingByPhone;
      }

      return tx.user.update({
        where: { id: existingByPhone.id, phone },
        data: { name, email },
      });
    }

    const existingByEmail = await tx.user.findUnique({
      where: { email: identity.email },
    });

    if (existingByEmail) {
      if (existingByEmail.phone && existingByEmail.phone !== phone) {
        throw new Error("Zalo identity conflict");
      }

      return tx.user.update({
        where: { id: existingByEmail.id, email: identity.email, AND: { phone: existingByEmail.phone } },
        data: {
          phone,
          name: existingByEmail.name || identity.name,
        },
      });
    }

    return tx.user.create({
      data: {
        phone,
        name: identity.name,
        email: identity.email,
      },
    });
  });
}

export async function findOrCreateZaloOAuthUser(
  appId: string,
  profile: { id: string; name: string | null; image: string | null },
  expectedUserId?: string,
) {
  const identity = {
    provider: zaloOAuthProviderId,
    providerAccountId: `${appId}:${profile.id}`,
  };
  const where = { provider_providerAccountId: identity };
  const select = { user: { select: { id: true, name: true, email: true, image: true } } };
  const existing = await prisma.account.findUnique({ where, select });
  if (expectedUserId) return existing?.user.id === expectedUserId ? existing.user : null;
  if (existing) return existing.user;

  try {
    const account = await prisma.account.create({
      data: {
        ...identity,
        type: "oauth",
        user: { create: { name: profile.name, image: profile.image } },
      },
      select,
    });
    return account.user;
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
      throw error;
    }

    // The nested write rolls back if a concurrent callback creates this account first.
    const account = await prisma.account.findUniqueOrThrow({ where, select });
    return account.user;
  }
}
