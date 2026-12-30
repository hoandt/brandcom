-- CreateEnum
CREATE TYPE "PancakeWebhookTarget" AS ENUM ('SWIFTHUB', 'ORDER_STATUS');

-- AlterTable
ALTER TABLE "PancakeOrderSync" ADD COLUMN     "lastWebhookStatus" INTEGER,
ADD COLUMN     "lastWebhookUpdatedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PancakeWebhookDelivery" (
    "eventId" TEXT NOT NULL,
    "target" "PancakeWebhookTarget" NOT NULL,
    "shopId" INTEGER NOT NULL,
    "body" BYTEA,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "outcome" TEXT,
    "responseCode" INTEGER,
    "orderId" TEXT,

    CONSTRAINT "PancakeWebhookDelivery_pkey" PRIMARY KEY ("eventId","target")
);

-- CreateIndex
CREATE INDEX "PancakeWebhookDelivery_nextAttemptAt_idx" ON "PancakeWebhookDelivery"("nextAttemptAt");
