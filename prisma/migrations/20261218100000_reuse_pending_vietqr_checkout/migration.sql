CREATE TABLE "VietQrCheckoutAttempt" (
    "reference" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    CONSTRAINT "VietQrCheckoutAttempt_pkey" PRIMARY KEY ("reference"),
    CONSTRAINT "VietQrCheckoutAttempt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "VietQrCheckoutAttempt_orderId_idx" ON "VietQrCheckoutAttempt"("orderId");
CREATE INDEX "Order_userId_createdAt_idx" ON "Order"("userId", "createdAt");
