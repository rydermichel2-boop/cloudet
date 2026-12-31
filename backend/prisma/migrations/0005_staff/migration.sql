CREATE TABLE "Staff" (
  "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "name" TEXT NOT NULL, "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Staff_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Staff_businessId_idx" ON "Staff"("businessId");
ALTER TABLE "Booking" ADD COLUMN "staffId" TEXT, ADD COLUMN "staffName" TEXT;
-- Un turno por empleado y horario. Índice que Prisma no declara: conservar esta migración.
DROP INDEX "Booking_slot_key";
CREATE UNIQUE INDEX "Booking_slot_key" ON "Booking"("businessId", COALESCE("staffId", ''), "startsAt") WHERE "status" <> 'cancelled';
