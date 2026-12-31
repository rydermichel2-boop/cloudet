import type { IncomingMessage } from 'node:http';
import { canReview } from '../../shared/domain/activity.ts';
import type { Route } from './activity-routes.ts';
import type { Store, User } from './store.ts';
import * as check from './validate.ts';
import { HttpError } from './validate.ts';

interface Context {
  store: Store;
  now: () => Date;
  readBody: (request: IncomingMessage) => Promise<Record<string, unknown>>;
  requireUser: (request: IncomingMessage) => Promise<{ user: User }>;
}

export function socialRoutes({ store, now, readBody, requireUser }: Context): Record<string, Route> {
  async function shopBySlug(slug: string) {
    const shop = await store.findBusinessBySlug(slug);
    if (!shop) throw new HttpError(404, 'No encontramos ese comercio.');
    return shop;
  }

  return {
    // Página pública del comercio (con sesión). No expone teléfono ni dueño.
    'GET /api/businesses/:id': async (request, slug) => {
      await requireUser(request);
      const shop = await shopBySlug(slug);
      const items = (await store.listItems(shop.id)).map(({ id, kind, name, description, priceArs }) => ({ id, kind, name, description, priceArs }));
      const { businessName, category, address, city } = shop;
      return [200, { business: { businessName, slug: shop.slug, category, address, city }, items }];
    },

    'GET /api/businesses/:id/reviews': async (request, slug) => {
      const { user } = await requireUser(request);
      const shop = await shopBySlug(slug);
      const reviews = await store.listReviews(shop.id);
      const average = reviews.length ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 10) / 10 : null;
      // No se expone quién escribió cada reseña; `mine` marca la propia.
      return [200, {
        average, count: reviews.length,
        reviews: reviews.map(({ rating, comment, updatedAt, customerId }) => ({ rating, comment, updatedAt, mine: customerId === user.id })),
      }];
    },

    'PUT /api/businesses/:id/review': async (request, slug) => {
      const { user } = await requireUser(request);
      const shop = await shopBySlug(slug);
      const { rating, comment } = check.review(await readBody(request));
      const mine = async <T extends { businessId: string }>(list: Promise<T[]>) => (await list).filter((r) => r.businessId === shop.id);
      const history = {
        orders: (await mine(store.listOrders({ customerId: user.id }))).map((o) => o.status),
        bookings: (await mine(store.listBookings({ customerId: user.id }))).map((b) => b.status),
      };
      if (!canReview(history)) throw new HttpError(403, 'Podés reseñar después de comprar o atenderte en este comercio.');
      await store.saveReview({ businessId: shop.id, customerId: user.id, rating, comment, updatedAt: now() });
      return [200, { rating, comment }];
    },

    'DELETE /api/businesses/:id/review': async (request, slug) => {
      const { user } = await requireUser(request);
      const shop = await shopBySlug(slug);
      if (!(await store.deleteReview(shop.id, user.id))) throw new HttpError(404, 'No tenés una reseña en este comercio.');
      return [200, { ok: true }];
    },

    'GET /api/favorites': async (request) => {
      const { user } = await requireUser(request);
      const shops = await Promise.all((await store.listFavorites(user.id)).map((id) => store.findBusinessById(id)));
      const favorites = shops.flatMap((s) => (s ? [{ businessName: s.businessName, slug: s.slug, category: s.category, address: s.address, city: s.city }] : []));
      return [200, { favorites }];
    },

    'PUT /api/favorites/:id': async (request, slug) => {
      const { user } = await requireUser(request);
      await store.addFavorite(user.id, (await shopBySlug(slug)).id);
      return [200, { ok: true }];
    },

    'DELETE /api/favorites/:id': async (request, slug) => {
      const { user } = await requireUser(request);
      await store.removeFavorite(user.id, (await shopBySlug(slug)).id);
      return [200, { ok: true }];
    },
  };
}
