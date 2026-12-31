ALTER TABLE "Order" ADD COLUMN "discountArs" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Staff" ADD COLUMN "branchId" TEXT;
CREATE TABLE "Coupon" ("id" TEXT PRIMARY KEY, "businessId" TEXT NOT NULL, "code" TEXT NOT NULL, "percent" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL, "productIds" TEXT[], "serviceIds" TEXT[]);
CREATE UNIQUE INDEX "Coupon_businessId_code_key" ON "Coupon"("businessId", "code");
CREATE TABLE "Redemption" ("id" TEXT PRIMARY KEY, "couponId" TEXT NOT NULL, "userId" TEXT NOT NULL);
CREATE TABLE "Featured" ("id" TEXT PRIMARY KEY, "businessId" TEXT NOT NULL, "itemId" TEXT, "branchId" TEXT, "days" INTEGER NOT NULL,
  "totalArs" INTEGER NOT NULL, "status" TEXT NOT NULL, "startsAt" TIMESTAMP(3), "endsAt" TIMESTAMP(3));
CREATE TABLE "Contact" ("id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "contactId" TEXT NOT NULL);
CREATE INDEX "Contact_userId_idx" ON "Contact"("userId");
CREATE TABLE "Block" ("id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "blockedId" TEXT NOT NULL);
CREATE TABLE "Report" ("id" TEXT PRIMARY KEY, "reporterId" TEXT NOT NULL, "reportedId" TEXT NOT NULL, "reason" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL);
CREATE TABLE "Message" ("id" TEXT PRIMARY KEY, "fromId" TEXT NOT NULL, "toId" TEXT NOT NULL, "kind" TEXT NOT NULL, "mime" TEXT,
  "payload" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL);
CREATE INDEX "Message_fromId_toId_idx" ON "Message"("fromId", "toId");
CREATE TABLE "Notification" ("id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "text" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL);
CREATE INDEX "Notification_userId_idx" ON "Notification"("userId");
CREATE TABLE "Branch" ("id" TEXT PRIMARY KEY, "businessId" TEXT NOT NULL, "name" TEXT NOT NULL, "address" TEXT NOT NULL, "city" TEXT NOT NULL);
CREATE TABLE "Downgrade" ("id" TEXT PRIMARY KEY, "at" TIMESTAMP(3) NOT NULL, "plan" TEXT NOT NULL);
