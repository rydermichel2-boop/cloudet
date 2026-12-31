import { randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { featuredStatus, type Coupon, type Featured } from '../../shared/domain/extras.ts';
import { quoteFeatured } from '../../shared/domain/pricing.ts';
import type { Route } from './activity-routes.ts';
import { requireAdmin, type Context } from './context.ts';
import * as check from './validate.ts';
import { HttpError } from './validate.ts';

export function commerceRoutes(context: Context): Record<string, Route> {
  const { store, now, readBody, requireBusiness } = context;
  const coupons = store.table('coupon');
  const featured = store.table('featured');
  const view = (f: Featured) => ({ ...f, status: featuredStatus(f, now()) });

  return {
    'GET /api/me/coupons': async (request) => [200, { coupons: await coupons.list({ businessId: (await requireBusiness(request)).id }) }],

    'POST /api/me/coupons': async (request) => {
      const shop = await requireBusiness(request);
      const body = await readBody(request);
      const { percent, itemIds } = body;
      if (typeof percent !== 'number' || !Number.isInteger(percent) || percent < 1 || percent > 100) {
        throw new HttpError(400, 'El porcentaje debe ser un número de 1 a 100.');
      }
      const items = await store.listItems(shop.id);
      const chosen = Array.isArray(itemIds) ? items.filter((i) => itemIds.includes(i.id)) : [];
      if (!chosen.length || !Array.isArray(itemIds) || chosen.length !== itemIds.length) {
        throw new HttpError(400, 'Elegí productos o servicios de tu catálogo.');
      }
      const coupon: Coupon = {
        id: randomUUID(), businessId: shop.id, code: randomBytes(5).toString('hex').toUpperCase(), percent,
        expiresAt: check.futureDate(body, 'expiresAt', now()),
        productIds: chosen.filter((i) => i.kind === 'product').map((i) => i.id),
        serviceIds: chosen.filter((i) => i.kind === 'service').map((i) => i.id),
      };
      await coupons.insert(coupon);
      return [201, coupon];
    },

    'DELETE /api/me/coupons/:id': async (request, id) => {
      const shop = await requireBusiness(request);
      if ((await coupons.get(id))?.businessId !== shop.id) throw new HttpError(404, 'No encontramos ese cupón.');
      await coupons.remove(id);
      return [200, { ok: true }];
    },

    'GET /api/me/featured': async (request) => {
      const shop = await requireBusiness(request);
      return [200, { featured: (await featured.list({ businessId: shop.id })).map(view) }];
    },

    'POST /api/me/featured': async (request) => {
      const shop = await requireBusiness(request);
      const { days, itemId = null, branchId = null } = await readBody(request);
      if (itemId !== null && !(await store.findItem(shop.id, String(itemId)))) throw new HttpError(404, 'No encontramos ese producto o servicio.');
      if (branchId !== null && (await store.table('branch').get(String(branchId)))?.businessId !== shop.id) {
        throw new HttpError(404, 'No encontramos esa sucursal.');
      }
      let totalArs: number;
      try { totalArs = quoteFeatured(Number(days), now()).totalArs; }
      catch (error) { throw new HttpError(400, (error as Error).message); }
      const entry: Featured = {
        id: randomUUID(), businessId: shop.id, itemId: itemId as string | null, branchId: branchId as string | null,
        days: Number(days), totalArs, status: 'pending', startsAt: null, endsAt: null,
      };
      await featured.insert(entry);
      return [201, entry];
    },

    'DELETE /api/me/featured/:id': async (request, id) => {
      const shop = await requireBusiness(request);
      const entry = await featured.get(id);
      if (entry?.businessId !== shop.id) throw new HttpError(404, 'No encontramos ese destacado.');
      if (entry.status !== 'pending') throw new HttpError(409, 'Solo se puede cancelar un destacado pendiente.');
      await featured.update(id, { status: 'cancelled' });
      return [200, { ok: true }];
    },

    // Mientras no esté Getnet, el dueño de la app confirma el pago a mano.
    'PATCH /api/admin/featured/:id': async (request: IncomingMessage, id) => {
      const admin = await requireAdmin(context, request);
      const { status } = await readBody(request);
      if (status !== 'active' && status !== 'rejected') throw new HttpError(400, 'El estado debe ser active o rejected.');
      const entry = await featured.get(id);
      if (!entry) throw new HttpError(404, 'No encontramos ese destacado.');
      if (entry.status !== 'pending') throw new HttpError(409, 'Ese destacado ya fue resuelto.');
      const startsAt = status === 'active' ? now() : null;
      const endsAt = startsAt && new Date(startsAt.getTime() + entry.days * 86_400_000);
      await featured.update(id, { status, startsAt, endsAt });
      await store.addAudit(admin.id, `featured:${status}`, entry.businessId);
      return [200, view({ ...entry, status, startsAt, endsAt })];
    },
  };
}
