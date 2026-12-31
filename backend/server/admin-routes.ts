// Consultas del panel del dueño de la app. Todas exigen un número de ADMIN_PHONES.
import { effectivePlan } from '../../shared/domain/plans.ts';
import { staffLimit } from '../../shared/domain/staff.ts';
import type { Route } from './activity-routes.ts';
import { requireAdmin, type Context } from './context.ts';

export function adminRoutes(context: Context): Record<string, Route> {
  const { store, now } = context;

  async function account(userId: string) {
    const user = await store.findUserById(userId);
    const business = await store.findBusinessByOwner(userId);
    return { phone: user?.phone, businessName: business?.businessName ?? null };
  }

  return {
    'GET /api/admin/businesses': async (request) => {
      await requireAdmin(context, request);
      const businesses = await Promise.all((await store.listBusinesses()).map(async (b) => ({
        slug: b.slug, businessName: b.businessName, city: b.city, phone: (await store.findUserById(b.ownerId))?.phone,
        plan: effectivePlan(b.plan, b.paidUntil, now()), paidUntil: b.paidUntil, sellerLimit: staffLimit(b.sellerLimit),
      })));
      return [200, { businesses }];
    },

    'GET /api/admin/featured': async (request) => {
      await requireAdmin(context, request);
      const featured = await Promise.all((await store.table('featured').list({ status: 'pending' })).map(async (f) => ({
        id: f.id, days: f.days, totalArs: f.totalArs,
        businessName: (await store.findBusinessById(f.businessId))?.businessName,
        itemName: f.itemId ? (await store.findItemById(f.itemId))?.name ?? null : null,
        branchName: f.branchId ? (await store.table('branch').get(f.branchId))?.name ?? null : null,
      })));
      return [200, { featured }];
    },

    'GET /api/admin/reports': async (request) => {
      await requireAdmin(context, request);
      const reports = (await store.table('report').list()).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return [200, { reports: await Promise.all(reports.map(async (r) => ({
        ...r, reporter: await account(r.reporterId), reported: await account(r.reportedId),
      }))) }];
    },
  };
}
