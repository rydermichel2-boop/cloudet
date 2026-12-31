import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { canModifyBooking, changeOrderStatus, completeBooking, type Actor, type OrderStatus } from '../../shared/domain/activity.ts';
import { effectivePlan, PLANS } from '../../shared/domain/plans.ts';
import type { Order, OrderLine, ServiceBooking } from '../../shared/domain/records.ts';
import type { Business, Store, User } from './store.ts';
import * as check from './validate.ts';
import { HttpError } from './validate.ts';

export type Route = (request: IncomingMessage, id: string) => Promise<[number, unknown]>;

interface Context {
  store: Store;
  now: () => Date;
  readBody: (request: IncomingMessage) => Promise<Record<string, unknown>>;
  requireUser: (request: IncomingMessage) => Promise<{ user: User }>;
  requireBusiness: (request: IncomingMessage) => Promise<Business>;
}

const STALE = 'El estado cambió mientras tanto. Actualizá y probá de nuevo.';
const NOT_ALLOWED = 'Ese cambio de estado no está permitido.';

export function activityRoutes({ store, now, readBody, requireUser, requireBusiness }: Context): Record<string, Route> {
  /** Devuelve el rol de quien llama; a un tercero se le responde que no existe. */
  async function actorFor(userId: string, record: { customerId: string; businessId: string } | null): Promise<Actor> {
    if (record?.customerId === userId) return 'customer';
    if (record && (await store.findBusinessByOwner(userId))?.id === record.businessId) return 'business';
    throw new HttpError(404, 'No encontramos ese registro.');
  }

  async function forCustomer<T extends { businessId: string }>(record: T) {
    const shop = await store.findBusinessById(record.businessId);
    return { ...record, business: shop && { businessName: shop.businessName, slug: shop.slug, address: shop.address, city: shop.city } };
  }
  const forBusiness = async <T extends { customerId: string }>(record: T) =>
    ({ ...record, customerPhone: (await store.findUserById(record.customerId))?.phone });

  async function offer(itemId: string, userId: string, kind: 'product' | 'service') {
    const item = await store.findItemById(itemId);
    if (!item || item.kind !== kind) throw new HttpError(404, kind === 'product' ? 'No encontramos ese producto.' : 'No encontramos ese servicio.');
    const shop = (await store.findBusinessById(item.businessId))!;
    if (shop.ownerId === userId) throw new HttpError(400, 'No podés comprar ni reservar en tu propio comercio.');
    return { item, shop };
  }

  const monthlyMax = (shop: Business) => PLANS[effectivePlan(shop.plan, shop.paidUntil, now())].maxMonthlyBookings;
  const full = () => new HttpError(409, 'El comercio no tiene más turnos disponibles en ese mes.');

  const taken = () => new HttpError(409, 'Ese horario ya está reservado.');

  return {
    'POST /api/orders': async (request) => {
      const { user } = await requireUser(request);
      const requested = check.orderLines(await readBody(request));
      const lines: OrderLine[] = [];
      let businessId = '';
      for (const { itemId, quantity } of requested) {
        const { item } = await offer(itemId, user.id, 'product');
        if (businessId && item.businessId !== businessId) throw new HttpError(400, 'Cada pedido es de un solo comercio.');
        businessId = item.businessId;
        lines.push({ itemId, quantity, name: item.name, priceArs: item.priceArs });
      }
      const totalArs = lines.reduce((sum, line) => sum + line.priceArs * line.quantity, 0);
      if (totalArs > 2_000_000_000) throw new HttpError(400, 'El total del pedido es demasiado grande.');
      const order: Order = { id: randomUUID(), businessId, customerId: user.id, status: 'pending', lines, totalArs, createdAt: now() };
      await store.createOrder(order);
      return [201, await forCustomer(order)];
    },

    'GET /api/orders': async (request) => {
      const { user } = await requireUser(request);
      return [200, { orders: await Promise.all((await store.listOrders({ customerId: user.id })).map(forCustomer)) }];
    },

    'GET /api/me/orders': async (request) => {
      const shop = await requireBusiness(request);
      return [200, { orders: await Promise.all((await store.listOrders({ businessId: shop.id })).map(forBusiness)) }];
    },

    'POST /api/orders/:id/status': async (request, id) => {
      const { user } = await requireUser(request);
      const order = await store.findOrder(id);
      const actor = await actorFor(user.id, order);
      const to = (await readBody(request)).status as OrderStatus;
      let status: OrderStatus;
      try { status = changeOrderStatus(order!.status, to, actor); }
      catch { throw new HttpError(409, NOT_ALLOWED); }
      if (!(await store.setOrderStatus(id, order!.status, status))) throw new HttpError(409, STALE);
      return [200, { ...order, status }];
    },

    'POST /api/bookings': async (request) => {
      const { user } = await requireUser(request);
      const body = await readBody(request);
      const startsAt = check.futureDate(body, 'startsAt', now());
      const { item, shop } = await offer(check.text(body, 'itemId'), user.id, 'service');
      const booking: ServiceBooking = {
        id: randomUUID(), businessId: shop.id, customerId: user.id, status: 'scheduled',
        itemId: item.id, name: item.name, priceArs: item.priceArs, startsAt, createdAt: now(),
      };
      const result = await store.createBooking(booking, monthlyMax(shop));
      if (result === 'taken') throw taken();
      if (result === 'full') throw full();
      return [201, await forCustomer(booking)];
    },

    'GET /api/bookings': async (request) => {
      const { user } = await requireUser(request);
      return [200, { bookings: await Promise.all((await store.listBookings({ customerId: user.id })).map(forCustomer)) }];
    },

    'GET /api/me/bookings': async (request) => {
      const shop = await requireBusiness(request);
      return [200, { bookings: await Promise.all((await store.listBookings({ businessId: shop.id })).map(forBusiness)) }];
    },

    'PUT /api/bookings/:id': async (request, id) => {
      const { user } = await requireUser(request);
      const booking = await store.findBooking(id);
      const actor = await actorFor(user.id, booking);
      const startsAt = check.futureDate(await readBody(request), 'startsAt', now());
      if (!canModifyBooking(booking!.status, actor, booking!.startsAt, now())) {
        throw new HttpError(409, 'Ya no podés cambiar este turno.');
      }
      const next = { ...booking!, startsAt };
      const result = await store.updateBooking(booking!, next, monthlyMax((await store.findBusinessById(booking!.businessId))!));
      if (result === 'taken') throw taken();
      if (result === 'full') throw full();
      if (result === 'stale') throw new HttpError(409, STALE);
      return [200, next];
    },

    'POST /api/bookings/:id/status': async (request, id) => {
      const { user } = await requireUser(request);
      const booking = await store.findBooking(id);
      const actor = await actorFor(user.id, booking);
      const to = (await readBody(request)).status;
      const current = booking!;
      let next: ServiceBooking;
      if (to === 'cancelled' && canModifyBooking(current.status, actor, current.startsAt, now())) {
        next = { ...current, status: 'cancelled' };
      } else if (to === 'done' && actor === 'business' && current.status === 'scheduled') {
        next = { ...current, status: completeBooking(current.status, actor) };
      } else {
        throw new HttpError(409, NOT_ALLOWED);
      }
      if ((await store.updateBooking(current, next, Infinity)) !== 'ok') throw new HttpError(409, STALE);
      return [200, next];
    },
  };
}
