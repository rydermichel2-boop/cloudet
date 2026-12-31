import { randomUUID } from 'node:crypto';
import { effectivePlan, freeDowngradeExcess } from '../../shared/domain/plans.ts';
import type { Store } from './store.ts';

/**
 * Tareas periódicas: pasa a Gratis los planes vencidos y, 24 horas después de una baja,
 * elimina los productos sobrantes y cancela los turnos sobrantes. Borra datos: es la regla de baja.
 */
export async function runMaintenance(store: Store, now: Date, random: () => number = Math.random) {
  const downgrades = store.table('downgrade');
  for (const shop of await store.listPaidBusinesses()) {
    if (effectivePlan(shop.plan, shop.paidUntil, now) !== 'free') continue;
    // Las 24 horas para respaldar corren desde que se aplica la baja, aunque el servidor haya estado apagado.
    await downgrades.insert({ id: shop.id, at: now, plan: 'free' });
    await store.table('notification').insert({
      id: randomUUID(), userId: shop.ownerId, createdAt: now,
      text: 'Tu cuenta pasó a Gratis. Tenés 24 horas para descargar el respaldo de tus productos.',
    });
    await store.setPlan(shop.id, 'free', null);
  }

  for (const { id: businessId, at } of await downgrades.list()) {
    if (now.getTime() < at.getTime() + 24 * 3_600_000) continue;
    const products = (await store.listItems(businessId)).filter((i) => i.kind === 'product');
    const bookings = (await store.listBookings({ businessId })).filter((b) => b.status === 'scheduled' && b.startsAt > now);
    const excess = freeDowngradeExcess({ downgradedAt: at, now, productIds: products.map((p) => p.id), confirmedBookings: bookings, random });
    for (const id of excess.productIds) await store.deleteItem(businessId, id);
    for (const booking of bookings.filter((b) => excess.bookingIds.includes(b.id))) {
      if (!(await store.setBookingStatus(booking, 'cancelled'))) continue;
      const when = booking.startsAt.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
      await store.table('notification').insert({
        id: randomUUID(), userId: booking.customerId, createdAt: now,
        text: `Se canceló tu turno de "${booking.name}" del ${when}. Podés reservar otro horario.`,
      });
    }
    await downgrades.remove(businessId);
  }
}
