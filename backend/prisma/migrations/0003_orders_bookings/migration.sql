CREATE TABLE "Order" (
  "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "status" TEXT NOT NULL,
  "lines" JSONB NOT NULL, "totalArs" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Booking" (
  "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "itemId" TEXT NOT NULL,
  "name" TEXT NOT NULL, "priceArs" INTEGER NOT NULL, "startsAt" TIMESTAMP(3) NOT NULL,
  "month" TEXT NOT NULL, "status" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Order_businessId_idx" ON "Order"("businessId");
CREATE INDEX "Order_customerId_idx" ON "Order"("customerId");
CREATE INDEX "Booking_businessId_month_idx" ON "Booking"("businessId", "month");
CREATE INDEX "Booking_customerId_idx" ON "Booking"("customerId");
