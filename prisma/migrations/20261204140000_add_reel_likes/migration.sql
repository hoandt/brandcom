CREATE TABLE "ReelLike" (
    "reelId" VARCHAR(64) NOT NULL,
    "browserId" UUID NOT NULL,

    CONSTRAINT "ReelLike_pkey" PRIMARY KEY ("reelId", "browserId")
);

CREATE INDEX "ReelLike_browserId_idx" ON "ReelLike"("browserId");
