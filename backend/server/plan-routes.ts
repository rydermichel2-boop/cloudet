import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Branch } from '../../shared/domain/extras.ts';
import { effectivePlan, PLANS, productsToCsv, type PlanId } from '../../shared/domain/plans.ts';
import type { Route } from './activity-routes.ts';
import { requireAdmin, type Context } from './context.ts';
import * as check from './validate.ts';
import { HttpError } from './validate.ts';

const ORDER: PlanId[] = ['free', 'starter', 'premium'];
const icsText = (value: string) => value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const icsDate = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '');

export function planRoutes(context: Context): Record<string, Route> {
  const { store, now, readBody, requireBusiness, requireUser } = context;
  const branches = store.table('branch');

  return {
    'GET /api/me/plan': async (request) => {
      const shop = await requireBusiness(request);
      const plan = effectivePlan(shop.plan, shop.paidUntil, now());
      const pending = await store.table('downgrade').get(shop.id);
      return [200, { plan, paidUntil: shop.paidUntil, ...PLANS[plan], exportUntil: pending && new Date(pending.at.getTime() + 24 * 3_600_000) }];
    },

    // El comercio puede bajar solo. Subir requiere el pago.
    'POST /api/me/plan/downgrade': async (request) => {
      const shop = await requireBusiness(request);
      const { plan } = await readBody(request);
      const current = effectivePlan(shop.plan, shop.paidUntil, now());
      const target = ORDER.indexOf(plan as PlanId);
      if (target < 0 || target >= ORDER.indexOf(current)) throw new HttpError(400, 'Elegí un plan menor al actual.');
      await store.setPlan(shop.id, plan as PlanId, plan === 'free' ? null : shop.paidUntil);
      if (plan === 'free') await store.table('downgrade').insert({ id: shop.id, at: now(), plan: 'free' });
      return [200, { plan }];
    },

    // Mientras no esté Getnet, el dueño de la app activa los planes pagos a mano.
    'PATCH /api/admin/plans/:id': async (request: IncomingMessage, slug) => {
      const admin = await requireAdmin(context, request);
      const body = await readBody(request);
      if (body.plan !== 'starter' && body.plan !== 'premium') throw new HttpError(400, 'El plan debe ser starter o premium.');
      const shop = await store.findBusinessBySlug(slug);
      if (!shop) throw new HttpError(404, 'No encontramos ese comercio.');
      const paidUntil = check.futureDate(body, 'paidUntil', now());
      await store.setPlan(shop.id, body.plan, paidUntil);
      await store.table('downgrade').remove(shop.id);
      await store.addAudit(admin.id, `plan:${body.plan}`, shop.id);
      return [200, { slug, plan: body.plan, paidUntil }];
    },

    'GET /api/me/products.csv': async (request) => {
      const shop = await requireBusiness(request);
      const products = (await store.listItems(shop.id)).filter((i) => i.kind === 'product');
      return [200, productsToCsv(products), 'text/csv; charset=utf-8'];
    },

    'PUT /api/me/location': async (request) => {
      const shop = await requireBusiness(request);
      const location = check.location(await readBody(request));
      await store.setLocation(shop.id, location);
      return [200, location];
    },

    'PUT /api/me/branches/:id': async (request, id) => {
      const shop = await requireBusiness(request);
      if ((await branches.get(id))?.businessId !== shop.id) throw new HttpError(404, 'No encontramos esa sucursal.');
      const location = check.location(await readBody(request));
      await branches.update(id, location);
      return [200, location];
    },

    'GET /api/me/branches': async (request) => [200, { branches: await branches.list({ businessId: (await requireBusiness(request)).id }) }],

    'POST /api/me/branches': async (request) => {
      const shop = await requireBusiness(request);
      const max = PLANS[effectivePlan(shop.plan, shop.paidUntil, now())].maxBranches;
      // La principal cuenta dentro del máximo.
      if (1 + (await branches.list({ businessId: shop.id })).length >= max) {
        throw new HttpError(403, max === 1 ? 'Las sucursales son del plan Premium.' : `Llegaste al límite de ${max} sucursales.`);
      }
      const body = await readBody(request);
      const branch: Branch = {
        id: randomUUID(), businessId: shop.id, name: check.text(body, 'name'),
        address: check.text(body, 'address', 200), city: check.text(body, 'city'),
      };
      await branches.insert(branch);
      return [201, branch];
    },

    'DELETE /api/me/branches/:id': async (request, id) => {
      const shop = await requireBusiness(request);
      if ((await branches.get(id))?.businessId !== shop.id) throw new HttpError(404, 'No encontramos esa sucursal.');
      if ((await store.listStaff(shop.id)).some((m) => m.branchId === id)) throw new HttpError(409, 'Primero quitá a sus vendedores.');
      await branches.remove(id);
      return [200, { ok: true }];
    },

    'GET /api/notifications': async (request) => {
      const { user } = await requireUser(request);
      return [200, { notifications: await store.table('notification').list({ userId: user.id }) }];
    },

    'GET /api/bookings/:id/calendar.ics': async (request, id) => {
      const { user } = await requireUser(request);
      const booking = await store.findBooking(id);
      const shop = booking && (await store.findBusinessById(booking.businessId));
      if (!booking || !shop || (booking.customerId !== user.id && shop.ownerId !== user.id)) {
        throw new HttpError(404, 'No encontramos ese turno.');
      }
      if (booking.status === 'cancelled') throw new HttpError(409, 'Ese turno está cancelado.');
      const lines = [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//tousapp//ES', 'BEGIN:VEVENT',
        `UID:${booking.id}@tousapp`, `DTSTAMP:${icsDate(now())}`, `DTSTART:${icsDate(booking.startsAt)}`,
        `SUMMARY:${icsText(`${booking.name} en ${shop.businessName}`)}`, `LOCATION:${icsText(`${shop.address}, ${shop.city}`)}`,
        'END:VEVENT', 'END:VCALENDAR', '',
      ];
      return [200, lines.join('\r\n'), 'text/calendar; charset=utf-8'];
    },
  };
}
