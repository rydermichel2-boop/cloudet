-- Prisma no declara índices parciales en el esquema: conservar esta migración.
CREATE UNIQUE INDEX "Booking_slot_key" ON "Booking"("businessId", "startsAt") WHERE "status" <> 'cancelled';
