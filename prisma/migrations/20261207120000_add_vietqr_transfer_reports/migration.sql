CREATE TABLE "VietQrTransferReport" (
    "orderId" TEXT NOT NULL,
    "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VietQrTransferReport_pkey" PRIMARY KEY ("orderId"),
    CONSTRAINT "VietQrTransferReport_orderId_fkey"
        FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
