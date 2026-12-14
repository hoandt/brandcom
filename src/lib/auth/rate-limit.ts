import "server-only"

import { createHmac } from "node:crypto"

import { prisma } from "@/lib/prisma"

type RateLimitResult = {
  allowed: boolean
  limit: number
  remaining: number
  retryAfterSeconds: number
  resetAt: Date
}

type ConsumeRateLimitOptions = {
  namespace: string
  identifier: string
  limit: number
  windowMs: number
}

function hashRateLimitKey(namespace: string, identifier: string) {
  const secret =
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    "local-rate-limit-secret"

  return createHmac("sha256", secret)
    .update(`${namespace}:${identifier}`)
    .digest("hex")
}

function getRetryAfterSeconds(expiresAt: Date, now: Date) {
  return Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000))
}

export function getClientIp(request: Request) {
  const headers = request.headers
  const forwardedFor = headers.get("x-forwarded-for")?.split(",")[0]?.trim()

  return (
    headers.get("cf-connecting-ip")?.trim() ||
    headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip")?.trim() ||
    forwardedFor ||
    "unknown"
  ).slice(0, 128)
}

export async function consumeRateLimit({
  namespace,
  identifier,
  limit,
  windowMs,
}: ConsumeRateLimitOptions): Promise<RateLimitResult> {
  const key = hashRateLimitKey(namespace, identifier)
  const now = new Date()
  const expiresAt = new Date(now.getTime() + windowMs)

  const [current] = await prisma.$queryRaw<{ attempts: number; expiresAt: Date }[]>`
    INSERT INTO "AuthRateLimit" AS bucket
      ("key", "attempts", "windowStartedAt", "expiresAt", "updatedAt")
    VALUES (${key}, 1, ${now}, ${expiresAt}, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE
        WHEN bucket."expiresAt" <= EXCLUDED."windowStartedAt" THEN 1
        ELSE bucket."attempts" + 1
      END,
      "windowStartedAt" = CASE
        WHEN bucket."expiresAt" <= EXCLUDED."windowStartedAt" THEN EXCLUDED."windowStartedAt"
        ELSE bucket."windowStartedAt"
      END,
      "expiresAt" = CASE
        WHEN bucket."expiresAt" <= EXCLUDED."windowStartedAt" THEN EXCLUDED."expiresAt"
        ELSE bucket."expiresAt"
      END,
      "updatedAt" = EXCLUDED."updatedAt"
    WHERE bucket."expiresAt" <= EXCLUDED."windowStartedAt" OR bucket."attempts" < ${limit}
    RETURNING "attempts", "expiresAt"
  `

  // A capped bucket returns no row and keeps its count and expiry.
  const bucket = current ?? await prisma.authRateLimit.findUnique({
    where: { key },
    select: { expiresAt: true },
  })
  const resetAt = bucket?.expiresAt ?? now

  return {
    allowed: Boolean(current),
    limit,
    remaining: current ? Math.max(0, limit - current.attempts) : 0,
    retryAfterSeconds: getRetryAfterSeconds(resetAt, now),
    resetAt,
  }
}
