"use server"

import { decode, encode } from "next-auth/jwt"
import { cookies } from "next/headers"

import { auth } from "@/auth"
import { Prisma } from "@/generated/prisma/client"
import { formatVietnamesePhone, normalizeVietnamesePhone, PhoneOtpError } from "@/lib/auth/phone-otp"
import { consumeRateLimit } from "@/lib/auth/rate-limit"
import { canChangeZaloPhone, clearZaloPhoneChange, getZaloOAuthConfig, zaloOAuthProviderId } from "@/lib/auth/zalo-oauth"
import { requestZaloOtp, verifyZaloOtp, ZaloOtpServiceError } from "@/lib/auth/zalo-otp-service"
import { getZaloUserIdentity } from "@/lib/auth/zalo-user"
import { prisma } from "@/lib/prisma"

const challengeLifetime = 5 * 60
const zaloAccount = { some: { provider: zaloOAuthProviderId } }

type PhoneVerificationFailure = {
  success: false
  code:
    | "UNAUTHORIZED"
    | "INVALID_PHONE"
    | "INVALID_OTP"
    | "OTP_EXPIRED"
    | "RATE_LIMITED"
    | "VERIFY_RATE_LIMITED"
    | "PHONE_ALREADY_SET"
    | "PHONE_UNCHANGED"
    | "PHONE_CHANGE_REAUTH_REQUIRED"
    | "PHONE_IN_USE"
    | "OTP_DELIVERY_UNAVAILABLE"
    | "OTP_VERIFICATION_UNAVAILABLE"
  retryAfterSeconds?: number
}

type SendCodeResult = PhoneVerificationFailure | {
  success: true
  data: { phone: string; expiresInSeconds: number; resendAfterSeconds: number }
}

type VerifyCodeResult = PhoneVerificationFailure | { success: true }

function getZaloCustomer(id: string) {
  return prisma.user.findUnique({
    where: { id, accounts: zaloAccount },
    select: { phone: true, email: true },
  })
}

function challengeCookieName(secure: boolean) {
  return `${secure ? "__Host-" : ""}auria.zalo-phone`
}

export async function sendZaloAccountPhoneCode(rawPhone: string, replaceExisting = false): Promise<SendCodeResult> {
  try {
    const id = (await auth())?.user?.id
    if (!id) return { success: false, code: "UNAUTHORIZED" }

    const config = getZaloOAuthConfig()
    if (!config) return { success: false, code: "OTP_DELIVERY_UNAVAILABLE" }
    if (typeof rawPhone !== "string") return { success: false, code: "INVALID_PHONE" }

    const phone = normalizeVietnamesePhone(rawPhone)
    const user = await getZaloCustomer(id)
    if (!user) return { success: false, code: "UNAUTHORIZED" }
    const previousPhone = user.phone
    if (previousPhone) {
      if (replaceExisting !== true) return { success: false, code: "PHONE_ALREADY_SET" }
      if (!(await canChangeZaloPhone(config, id))) {
        return { success: false, code: "PHONE_CHANGE_REAUTH_REQUIRED" }
      }
      if (phone === previousPhone) return { success: false, code: "PHONE_UNCHANGED" }
    }

    const rate = await consumeRateLimit({
      namespace: "zalo-account-phone-send",
      identifier: id,
      limit: 3,
      windowMs: challengeLifetime * 1000,
    })
    if (!rate.allowed) {
      return { success: false, code: "RATE_LIMITED", retryAfterSeconds: rate.retryAfterSeconds }
    }

    const sent = await requestZaloOtp(phone)
    if (sent.phone !== phone) return { success: false, code: "OTP_DELIVERY_UNAVAILABLE" }

    const maxAge = Math.min(Math.ceil(sent.expiresInSeconds), challengeLifetime)
    const name = challengeCookieName(config.secure)
    const token = await encode({ token: { sub: id, phone, previousPhone }, secret: config.authSecret, salt: name, maxAge })
    const jar = await cookies()
    jar.set(name, token, { httpOnly: true, secure: config.secure, sameSite: "strict", path: "/", maxAge })

    return { success: true, data: { ...sent, phone: formatVietnamesePhone(phone), expiresInSeconds: maxAge } }
  } catch (error) {
    if (error instanceof PhoneOtpError) return { success: false, code: error.code }
    if (error instanceof ZaloOtpServiceError && error.code === "RATE_LIMITED") {
      return { success: false, code: error.code, retryAfterSeconds: error.retryAfterSeconds }
    }
    console.error("[ZALO_ACCOUNT_PHONE_SEND] Request failed", { cause: error instanceof Error ? error.name : "UnknownError" })
    return { success: false, code: "OTP_DELIVERY_UNAVAILABLE" }
  }
}

export async function verifyZaloAccountPhoneCode(rawPhone: string, otp: string): Promise<VerifyCodeResult> {
  try {
    const id = (await auth())?.user?.id
    if (!id) return { success: false, code: "UNAUTHORIZED" }

    const config = getZaloOAuthConfig()
    if (!config) return { success: false, code: "OTP_VERIFICATION_UNAVAILABLE" }
    if (typeof rawPhone !== "string") return { success: false, code: "INVALID_PHONE" }
    if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) return { success: false, code: "INVALID_OTP" }

    const phone = normalizeVietnamesePhone(rawPhone)
    const user = await getZaloCustomer(id)
    if (!user) return { success: false, code: "UNAUTHORIZED" }
    if (user.phone === phone) return { success: true }

    const name = challengeCookieName(config.secure)
    const jar = await cookies()
    const token = jar.get(name)?.value
    const challenge = token && await decode({ token, secret: config.authSecret, salt: name }).catch(() => null)
    if (!challenge || challenge.sub !== id || challenge.phone !== phone || !challenge.exp || challenge.exp * 1000 <= Date.now()) {
      return { success: false, code: "OTP_EXPIRED" }
    }
    const previousPhone = typeof challenge.previousPhone === "string" ? challenge.previousPhone : null
    if (previousPhone !== user.phone) return { success: false, code: "OTP_EXPIRED" }
    if (previousPhone && !(await canChangeZaloPhone(config, id))) {
      return { success: false, code: "PHONE_CHANGE_REAUTH_REQUIRED" }
    }

    const rate = await consumeRateLimit({
      namespace: "zalo-account-phone-verify",
      identifier: id,
      limit: 8,
      windowMs: challengeLifetime * 1000,
    })
    if (!rate.allowed) return { success: false, code: "VERIFY_RATE_LIMITED" }

    if (await verifyZaloOtp(phone, otp) !== phone) return { success: false, code: "INVALID_OTP" }

    const clearPhoneAlias = previousPhone && user.email === getZaloUserIdentity(previousPhone).email
    // Compare the original phone and email before replacing a login number or its generated alias.
    const updated = await prisma.user.updateMany({
      where: { id, phone: previousPhone, accounts: zaloAccount, ...(previousPhone ? { email: user.email } : {}) },
      data: { phone, ...(clearPhoneAlias ? { email: null, emailVerified: null } : {}) },
    })
    if (!updated.count && (await getZaloCustomer(id))?.phone !== phone) {
      return { success: false, code: "OTP_EXPIRED" }
    }

    jar.set(name, "", { httpOnly: true, secure: config.secure, sameSite: "strict", path: "/", maxAge: 0 })
    if (previousPhone) await clearZaloPhoneChange(config)
    return { success: true }
  } catch (error) {
    if (error instanceof PhoneOtpError) return { success: false, code: error.code }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { success: false, code: "PHONE_IN_USE" }
    }
    if (error instanceof ZaloOtpServiceError && error.code === "RATE_LIMITED") {
      return { success: false, code: "VERIFY_RATE_LIMITED" }
    }
    console.error("[ZALO_ACCOUNT_PHONE_VERIFY] Verification failed", { cause: error instanceof Error ? error.name : "UnknownError" })
    return { success: false, code: "OTP_VERIFICATION_UNAVAILABLE" }
  }
}
