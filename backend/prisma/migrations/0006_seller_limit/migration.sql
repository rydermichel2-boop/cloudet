ALTER TABLE "Business" ADD COLUMN "sellerLimit" INTEGER;
CREATE TABLE "AuditLog" (
  "id" SERIAL NOT NULL, "adminId" TEXT NOT NULL, "action" TEXT NOT NULL, "businessId" TEXT NOT NULL,
  "before" INTEGER, "after" INTEGER, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);
