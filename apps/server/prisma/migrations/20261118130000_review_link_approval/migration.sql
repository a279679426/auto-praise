CREATE TABLE "StoreReviewLinkRequest" (
    "storeId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "meituanReviewUrl" TEXT,
    "dianpingReviewUrl" TEXT,
    "defaultPlatform" "Platform",
    "status" TEXT NOT NULL CHECK ("status" IN ('pending', 'approved', 'rejected')),
    "reason" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StoreReviewLinkRequest_pkey" PRIMARY KEY ("storeId"),
    CONSTRAINT "StoreReviewLinkRequest_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StoreReviewLinkRequest_id_key" ON "StoreReviewLinkRequest"("id");
