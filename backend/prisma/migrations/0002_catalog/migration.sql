ALTER TABLE "Business"
  ADD COLUMN "citySearch" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "plan" TEXT NOT NULL DEFAULT 'free',
  ADD COLUMN "paidUntil" TIMESTAMP(3);
CREATE TABLE "Item" (
  "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "kind" TEXT NOT NULL, "name" TEXT NOT NULL,
  "description" TEXT NOT NULL, "priceArs" INTEGER NOT NULL, "searchText" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Item_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Item_businessId_idx" ON "Item"("businessId");
ALTER TABLE "Item" ADD CONSTRAINT "Item_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
