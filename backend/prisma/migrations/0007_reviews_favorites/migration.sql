CREATE TABLE "Review" (
  "businessId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "rating" INTEGER NOT NULL,
  "comment" TEXT NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Review_pkey" PRIMARY KEY ("businessId", "customerId")
);
CREATE TABLE "Favorite" (
  "userId" TEXT NOT NULL, "businessId" TEXT NOT NULL,
  CONSTRAINT "Favorite_pkey" PRIMARY KEY ("userId", "businessId")
);
