"use server"

import bcrypt from "bcryptjs"
import { AuthError } from "next-auth"

import { auth, signIn } from "@/auth"
import { normalizeVietnamesePhone } from "@/lib/auth/phone-otp"
import { prisma } from "@/lib/prisma"

type ZaloOtpSignInResult =
  | { success: true; needsPasswordSetup: boolean }
  | {
      success: false
      code: "INVALID_OTP" | "OTP_VERIFICATION_UNAVAILABLE"
    }

type PhonePasswordSignInResult =
  | { success: true }
  | { success: false; code: "INVALID_CREDENTIALS" | "AUTH_UNAVAILABLE" }

type SetInitialZaloPasswordResult =
  | { success: true }
  | {
      success: false
      code:
        | "PASSWORD_TOO_SHORT"
        | "PASSWORD_TOO_LONG"
        | "PASSWORDS_DO_NOT_MATCH"
        | "UNAUTHORIZED"
        | "ACCOUNT_NOT_FOUND"
        | "UNKNOWN"
    }

export async function signInWithPhonePassword(
  phone: string,
  password: string,
): Promise<PhonePasswordSignInResult> {
  try {
    const redirectUrl = await signIn("customer-credentials", {
      phone,
      password,
      redirect: false,
      redirectTo: "/",
    })

    if (typeof redirectUrl === "string") {
      const error = new URL(redirectUrl, "http://localhost").searchParams.get(
        "error",
      )
      if (error) {
        return {
          success: false,
          code:
            error === "CredentialsSignin"
              ? "INVALID_CREDENTIALS"
              : "AUTH_UNAVAILABLE",
        }
      }
    }

    return { success: true }
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        success: false,
        code:
          error.type === "CredentialsSignin"
            ? "INVALID_CREDENTIALS"
            : "AUTH_UNAVAILABLE",
      }
    }

    console.error("[PHONE_PASSWORD_SIGN_IN] Unexpected failure", {
      cause: error instanceof Error ? error.name : "UnknownError",
    })
    return { success: false, code: "AUTH_UNAVAILABLE" }
  }
}

export async function signInWithZaloOtp(
  phone: string,
  otp: string,
): Promise<ZaloOtpSignInResult> {
  try {
    const redirectUrl = await signIn("zalo-otp", {
      phone,
      otp,
      redirect: false,
      redirectTo: "/",
    })

    if (typeof redirectUrl === "string") {
      const error = new URL(redirectUrl, "http://localhost").searchParams.get(
        "error",
      )

      if (error) {
        return {
          success: false,
          code:
            error === "CredentialsSignin"
              ? "INVALID_OTP"
              : "OTP_VERIFICATION_UNAVAILABLE",
        }
      }
    }

    let needsPasswordSetup = false
    try {
      const normalizedPhone = normalizeVietnamesePhone(phone)
      const user = await prisma.user.findUnique({
        where: { phone: normalizedPhone },
        select: { password: true },
      })
      needsPasswordSetup = Boolean(user && !user.password)
    } catch {
      needsPasswordSetup = false
    }

    return { success: true, needsPasswordSetup }
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        success: false,
        code:
          error.type === "CredentialsSignin"
            ? "INVALID_OTP"
            : "OTP_VERIFICATION_UNAVAILABLE",
      }
    }

    console.error("[ZALO_OTP_SIGN_IN] Unexpected failure", {
      cause: error instanceof Error ? error.name : "UnknownError",
    })
    return { success: false, code: "OTP_VERIFICATION_UNAVAILABLE" }
  }
}

export async function setInitialZaloPassword(
  password: string,
  confirmPassword: string,
): Promise<SetInitialZaloPasswordResult> {
  const session = await auth()
  if (!session?.user?.id) {
    return { success: false, code: "UNAUTHORIZED" }
  }

  if (typeof password !== "string" || password.length < 8) {
    return { success: false, code: "PASSWORD_TOO_SHORT" }
  }

  if (password.length > 72) {
    return { success: false, code: "PASSWORD_TOO_LONG" }
  }

  if (password !== confirmPassword) {
    return { success: false, code: "PASSWORDS_DO_NOT_MATCH" }
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, password: true },
    })

    if (!user) {
      return { success: false, code: "ACCOUNT_NOT_FOUND" }
    }

    // Only allow setting an initial password here; existing passwords must be changed in account settings.
    if (user.password) {
      return { success: true }
    }

    const hashedPassword = await bcrypt.hash(password, 10)
    await prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword },
    })

    return { success: true }
  } catch (error) {
    console.error("[SET_INITIAL_ZALO_PASSWORD] Unexpected failure", {
      cause: error instanceof Error ? error.name : "UnknownError",
    })
    return { success: false, code: "UNKNOWN" }
  }
}
