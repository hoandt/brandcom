CREATE TYPE "PancakeSyncStatus" AS ENUM ('PENDING', 'SYNCED', 'FAILED', 'VERIFY', 'SKIPPED');
CREATE TYPE "PancakeSyncOperation" AS ENUM ('CREATE', 'UPDATE', 'CANCEL');

CREATE TABLE "PancakeOrderSync" (
    "orderId" TEXT NOT NULL,
    "shopId" INTEGER NOT NULL,
    "pancakeOrderId" TEXT,
    "status" "PancakeSyncStatus" NOT NULL DEFAULT 'PENDING',
    "operation" "PancakeSyncOperation",
    "revision" INTEGER NOT NULL DEFAULT 1,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "lastOrderStatus" TEXT,
    "errorCode" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PancakeOrderSync_pkey" PRIMARY KEY ("orderId"),
    CONSTRAINT "PancakeOrderSync_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PancakeOrderSync_shopId_pancakeOrderId_key" ON "PancakeOrderSync"("shopId", "pancakeOrderId");
CREATE INDEX "PancakeOrderSync_shopId_status_updatedAt_idx" ON "PancakeOrderSync"("shopId", "status", "updatedAt");
