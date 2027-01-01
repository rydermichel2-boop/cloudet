export type OrderStatus = 'pending' | 'in_process' | 'delivered' | 'cancelled';
export type BookingStatus = 'scheduled' | 'done' | 'cancelled';
/** El rol y la titularidad los determina el servidor, nunca el cliente. */
export type Actor = 'business' | 'customer';

export const BOOKING_NOTICE_HOURS = 3;
/** Turnos por venir que un cliente puede tener a la vez en un comercio, para que nadie acapare la agenda. */
export const MAX_OPEN_BOOKINGS = 5;

export function changeOrderStatus(from: OrderStatus, to: OrderStatus, actor: Actor): OrderStatus {
  const allowed =
    (actor === 'business' && ((from === 'pending' && to === 'in_process') || (from === 'in_process' && to === 'delivered'))) ||
    (actor === 'customer' && from === 'pending' && to === 'cancelled');
  if (!allowed) throw new Error('Ese cambio de estado del pedido no está permitido.');
  return to;
}

/** Cambiar el horario o cancelar un turno. */
export function canModifyBooking(status: BookingStatus, actor: Actor, startsAt: Date, now: Date): boolean {
  // Un turno cuyo horario ya pasó no se mueve ni se cancela: solo se puede marcar como terminado.
  if (status !== 'scheduled' || startsAt <= now) return false;
  if (actor === 'business') return true;
  return startsAt.getTime() - now.getTime() >= BOOKING_NOTICE_HOURS * 3_600_000;
}

export function completeBooking(status: BookingStatus, actor: Actor): BookingStatus {
  if (status !== 'scheduled' || actor !== 'business') throw new Error('No podés marcar este turno como terminado.');
  return 'done';
}

export const canReview = (history: { orders: OrderStatus[]; bookings: BookingStatus[] }) =>
  history.orders.includes('delivered') || history.bookings.includes('done');
