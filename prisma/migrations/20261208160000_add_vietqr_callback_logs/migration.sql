CREATE TABLE "VietQrCallbackLog" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "deliveryKey" TEXT,
    "transactionId" TEXT,
    "eventId" TEXT,
    "messageId" TEXT,
    "bankCode" TEXT,
    "accountLastFour" TEXT,
    "bankReceivedAt" TIMESTAMP(3),
    "orderReference" TEXT,
    "orderId" TEXT,
    "orderNumber" TEXT,
    "amount" DECIMAL(20,0),
    "expectedAmount" DECIMAL(65,30),
    "currency" TEXT,
    "paymentStatus" TEXT,
    "outcome" TEXT NOT NULL,
    "httpStatus" INTEGER NOT NULL,
    "test" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VietQrCallbackLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "VietQrCallbackLog_createdAt_id_idx" ON "VietQrCallbackLog"("createdAt", "id");
CREATE INDEX "VietQrCallbackLog_transactionId_idx" ON "VietQrCallbackLog"("transactionId");
CREATE INDEX "VietQrCallbackLog_orderReference_idx" ON "VietQrCallbackLog"("orderReference");
CREATE INDEX "VietQrCallbackLog_orderNumber_idx" ON "VietQrCallbackLog"("orderNumber");
CREATE INDEX "VietQrCallbackLog_eventId_idx" ON "VietQrCallbackLog"("eventId");
