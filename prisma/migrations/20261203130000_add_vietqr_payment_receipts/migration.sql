CREATE TABLE "VietQrPaymentReceipt" (
    "transactionId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "amount" DECIMAL(20,0) NOT NULL,
    "currency" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VietQrPaymentReceipt_pkey" PRIMARY KEY ("transactionId")
);

CREATE UNIQUE INDEX "VietQrPaymentReceipt_orderId_key" ON "VietQrPaymentReceipt"("orderId");

ALTER TABLE "VietQrPaymentReceipt" ADD CONSTRAINT "VietQrPaymentReceipt_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
