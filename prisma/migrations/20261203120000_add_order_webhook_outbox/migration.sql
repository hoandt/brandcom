ALTER TABLE "Order" ADD COLUMN "webhookVersion" INTEGER NOT NULL DEFAULT 1;

CREATE TYPE "OrderWebhookStatus" AS ENUM ('PENDING', 'DELIVERED', 'FAILED');

CREATE TABLE "OrderWebhookOutbox" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderVersion" INTEGER NOT NULL,
    "eventType" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "OrderWebhookStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responseCode" INTEGER,
    "lastError" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderWebhookOutbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrderWebhookOutbox_orderId_orderVersion_eventType_key"
    ON "OrderWebhookOutbox"("orderId", "orderVersion", "eventType");

CREATE INDEX "OrderWebhookOutbox_status_nextAttemptAt_idx"
    ON "OrderWebhookOutbox"("status", "nextAttemptAt");
