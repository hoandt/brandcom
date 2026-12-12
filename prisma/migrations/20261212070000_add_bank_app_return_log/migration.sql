BEGIN;

CREATE TYPE "BankAppReturnOutcome" AS ENUM ('CHECKOUT', 'MISSING_CONTEXT', 'INVALID_CONTEXT');

CREATE TABLE "BankAppReturnLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" "BankAppReturnOutcome" NOT NULL,
    "destination" TEXT NOT NULL,
    "orderId" TEXT,
    "orderNumber" TEXT,

    CONSTRAINT "BankAppReturnLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BankAppReturnLog_createdAt_id_idx" ON "BankAppReturnLog" ("createdAt", "id");

COMMIT;
