CREATE TABLE "PancakeVariantMapping" (
    "shopId" INTEGER NOT NULL,
    "auriaVariantId" TEXT NOT NULL,
    "pancakeProductId" TEXT NOT NULL,
    "pancakeVariationId" TEXT NOT NULL,
    "pancakeProductName" TEXT NOT NULL,
    "pancakeVariantName" TEXT,
    "pancakeSku" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PancakeVariantMapping_pkey" PRIMARY KEY ("shopId", "auriaVariantId"),
    CONSTRAINT "PancakeVariantMapping_auriaVariantId_fkey" FOREIGN KEY ("auriaVariantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "PancakeVariantMapping_auriaVariantId_idx" ON "PancakeVariantMapping"("auriaVariantId");
