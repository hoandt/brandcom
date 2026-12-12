CREATE TABLE "ReelView" (
    "reelId" VARCHAR(64) NOT NULL,
    "viewerId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReelView_pkey" PRIMARY KEY ("reelId", "viewerId")
);
