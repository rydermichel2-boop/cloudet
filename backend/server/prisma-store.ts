// Requiere `npm install` y `npm run prisma:generate`. Se prueba con `npm run test:db`.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '@prisma/client';
import { searchable } from '../../shared/domain/catalog.ts';
import { monthKey } from '../../shared/domain/plans.ts';
import { assignStaff } from '../../shared/domain/staff.ts';
import { DuplicateError, SEARCH_PER_BUSINESS, type Business, type Store, type Table } from './store.ts';

async function unique<T>(operation: Promise<T>): Promise<void> {
  try {
    await operation;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      // Con adaptador, las columnas repetidas vienen en el error del driver y pueden traer comillas.
      const meta = error.meta as { target?: string[]; driverAdapterError?: { cause?: { constraint?: { fields?: string[] } } } } | undefined;
      const field = meta?.driverAdapterError?.cause?.constraint?.fields?.[0] ?? meta?.target?.[0] ?? '';
      throw new DuplicateError(field.replaceAll('"', ''));
    }
    throw error;
  }
}

export function prismaStore(connectionString = process.env.DATABASE_URL): Store & { close(): Promise<void> } {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  const searchText = (i: { name: string; description: string }) => searchable(`${i.name} ${i.description}`);
  const literal = (value: string) => value.replace(/[\\%_]/g, '\\$&');
  const fields = { id: true, businessId: true, kind: true, name: true, description: true, priceArs: true } as const;
  const booked = (tx: Prisma.TransactionClient, businessId: string, month: string) =>
    tx.booking.count({ where: { businessId, month, status: { not: 'cancelled' } } });
  const lock = (tx: Prisma.TransactionClient, businessId: string) =>
    tx.$queryRaw`SELECT "id" FROM "Business" WHERE "id" = ${businessId} FOR UPDATE`;
  const sameTime = (tx: Prisma.TransactionClient, b: { id: string; businessId: string }, startsAt: Date) =>
    tx.booking.findMany({ where: { id: { not: b.id }, businessId: b.businessId, startsAt, status: { not: 'cancelled' } }, select: { staffId: true } });
  const staffFields = { id: true, businessId: true, name: true, branchId: true } as const;
  // Cada tabla simple es un modelo de Prisma con el mismo nombre.
  function table(name: string): Table<any> {
    const model = (db as any)[name];
    return {
      async insert(data) {
        try { await model.create({ data }); return true; }
        catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return false;
          throw error;
        }
      },
      get: (id) => model.findUnique({ where: { id } }),
      list: (where) => model.findMany({ where }),
      async update(id, data) { await model.updateMany({ where: { id }, data }); },
      async remove(id) { return (await model.deleteMany({ where: { id } })).count === 1; },
    };
  }
  return {
    close: () => db.$disconnect(),
    table: table as Store['table'],
    async addAudit(adminId, action, businessId) { await db.auditLog.create({ data: { adminId, action, businessId } }); },
    listBusinesses: () => db.business.findMany({ orderBy: { businessName: 'asc' } }) as Promise<Business[]>,
    listPaidBusinesses: () => db.business.findMany({ where: { plan: { not: 'free' } } }) as Promise<Business[]>,
    createUser: (data) => unique(db.user.create({ data })),
    findUserByPhone: (phone) => db.user.findUnique({ where: { phone } }),
    findUserById: (id) => db.user.findUnique({ where: { id } }),
    async setPassword(id, passwordHash) { await db.user.update({ where: { id }, data: { passwordHash } }); },
    async createSession(tokenHash, userId) { await db.session.create({ data: { tokenHash, userId } }); },
    async findSession(tokenHash) { return (await db.session.findUnique({ where: { tokenHash } }))?.userId ?? null; },
    async deleteSession(tokenHash) { await db.session.deleteMany({ where: { tokenHash } }); },
    async deleteUserSessions(userId) { await db.session.deleteMany({ where: { userId } }); },
    createBusiness: (data) => unique(db.business.create({ data: { ...data, citySearch: searchable(data.city) } })),
    async setLocation(id, location) { await db.business.update({ where: { id }, data: location }); },
    findBusinessByOwner: (ownerId) => db.business.findUnique({ where: { ownerId } }) as Promise<Business | null>,
    createItem: (item, max) => db.$transaction(async (tx) => {
      // Bloquea el comercio para que dos altas a la vez no superen el límite.
      await tx.$queryRaw`SELECT "id" FROM "Business" WHERE "id" = ${item.businessId} FOR UPDATE`;
      if ((await tx.item.count({ where: { businessId: item.businessId, kind: item.kind } })) >= max) return false;
      await tx.item.create({ data: { ...item, searchText: searchText(item) } });
      return true;
    }),
    listItems: (businessId) => db.item.findMany({ where: { businessId }, select: fields, orderBy: { createdAt: 'asc' } }) as any,
    findItem: (businessId, id) => db.item.findFirst({ where: { businessId, id }, select: fields }) as any,
    findBusinessById: (id) => db.business.findUnique({ where: { id } }) as Promise<Business | null>,
    findItemById: (id) => db.item.findUnique({ where: { id }, select: fields }) as any,
    async createOrder(order) { await db.order.create({ data: order as any }); },
    findOrder: (id) => db.order.findUnique({ where: { id } }) as any,
    listOrders: (where) => db.order.findMany({ where, orderBy: { createdAt: 'asc' } }) as any,
    async setOrderStatus(id, from, to) { return (await db.order.updateMany({ where: { id, status: from }, data: { status: to } })).count === 1; },
    createBooking: (booking, { max, team, requested, perCustomer }) => db.$transaction(async (tx) => {
      await lock(tx, booking.businessId);
      if (perCustomer) {
        const where = { businessId: booking.businessId, customerId: booking.customerId, status: 'scheduled', startsAt: { gt: perCustomer.after } };
        if ((await tx.booking.count({ where })) >= perCustomer.max) return 'limit' as const;
      }
      const slot = assignStaff(team, await sameTime(tx, booking, booking.startsAt), requested);
      if (!slot) return 'taken' as const;
      const month = monthKey(booking.startsAt);
      if ((await booked(tx, booking.businessId, month)) >= max) return 'full' as const;
      const saved = { ...booking, ...slot };
      await tx.booking.create({ data: { ...saved, month } });
      return saved;
    }),
    findBooking: (id) => db.booking.findUnique({ where: { id } }).then((b) => b && (({ month: _, ...rest }) => rest)(b)) as any,
    listBookings: (where) => db.booking.findMany({ where, orderBy: { startsAt: 'asc' } }).then((all) => all.map(({ month: _, ...rest }) => rest)) as any,
    moveBooking: (previous, startsAt, { max, team, requested }) => db.$transaction(async (tx) => {
      await lock(tx, previous.businessId);
      const slot = assignStaff(team, await sameTime(tx, previous, startsAt), requested);
      if (!slot) return 'taken' as const;
      const month = monthKey(startsAt);
      if (month !== monthKey(previous.startsAt) && (await booked(tx, previous.businessId, month)) >= max) return 'full' as const;
      const result = await tx.booking.updateMany({
        where: { id: previous.id, status: previous.status, startsAt: previous.startsAt },
        data: { ...slot, startsAt, month },
      });
      return result.count === 1 ? { ...previous, ...slot, startsAt } : ('stale' as const);
    }),
    async setBookingStatus(previous, status) {
      const where = { id: previous.id, status: previous.status, startsAt: previous.startsAt };
      return (await db.booking.updateMany({ where, data: { status } })).count === 1;
    },
    async setPlan(id, plan, paidUntil) { await db.business.update({ where: { id }, data: { plan, paidUntil } }); },
    addStaff: (member, max) => db.$transaction(async (tx) => {
      await lock(tx, member.businessId);
      if ((await tx.staff.count({ where: { businessId: member.businessId, branchId: member.branchId ?? null, active: true } })) >= max) return false;
      await tx.staff.create({ data: member });
      return true;
    }),
    findBusinessBySlug: (slug) => db.business.findUnique({ where: { slug } }) as Promise<Business | null>,
    setSellerLimit: (businessId, limit, adminId) => db.$transaction(async (tx) => {
      await lock(tx, businessId);
      const shop = await tx.business.findUniqueOrThrow({ where: { id: businessId } });
      await tx.business.update({ where: { id: businessId }, data: { sellerLimit: limit } });
      await tx.auditLog.create({ data: { adminId, action: 'sellerLimit', businessId, before: shop.sellerLimit, after: limit } });
    }),
    listStaff: (businessId) => db.staff.findMany({ where: { businessId, active: true }, select: staffFields, orderBy: { createdAt: 'asc' } }),
    removeStaff: (businessId, id, now) => db.$transaction(async (tx) => {
      await lock(tx, businessId);
      if (!(await tx.staff.findFirst({ where: { id, businessId, active: true } }))) return 'missing' as const;
      if (await tx.booking.count({ where: { staffId: id, status: 'scheduled', startsAt: { gte: now } } })) return 'busy' as const;
      await tx.staff.update({ where: { id }, data: { active: false } });
      return 'ok' as const;
    }),
    async saveReview(review) {
      const { businessId, customerId } = review;
      await db.review.upsert({ where: { businessId_customerId: { businessId, customerId } }, create: review, update: review });
    },
    async deleteReview(businessId, customerId) { return (await db.review.deleteMany({ where: { businessId, customerId } })).count === 1; },
    listReviews: (businessId) => db.review.findMany({ where: { businessId }, orderBy: { updatedAt: 'desc' } }),
    async addFavorite(userId, businessId) {
      await db.favorite.upsert({ where: { userId_businessId: { userId, businessId } }, create: { userId, businessId }, update: {} });
    },
    async removeFavorite(userId, businessId) { await db.favorite.deleteMany({ where: { userId, businessId } }); },
    async listFavorites(userId) { return (await db.favorite.findMany({ where: { userId } })).map((f) => f.businessId); },
    async updateItem(item) { await db.item.update({ where: { id: item.id }, data: { ...item, searchText: searchText(item) } }); },
    async deleteItem(businessId, id) { return (await db.item.deleteMany({ where: { businessId, id } })).count === 1; },
    async searchItems(query, city, limit, only) {
      const inCity = city ? Prisma.sql`AND b."citySearch" = ${city}` : Prisma.empty;
      const chosen = only ? Prisma.sql`AND (i."id" = ANY(${only.itemIds}::text[]) OR i."businessId" = ANY(${only.businessIds}::text[]))` : Prisma.empty;
      const rows = await db.$queryRaw<any[]>`
        SELECT * FROM (
          SELECT i."id", i."kind", i."name", i."description", i."priceArs", i."createdAt",
            b."businessName", b."slug", b."address", b."city", b."latitude", b."longitude",
            row_number() OVER (PARTITION BY i."businessId" ORDER BY i."createdAt" DESC) AS "position"
          FROM "Item" i JOIN "Business" b ON b."id" = i."businessId"
          WHERE i."searchText" LIKE ${`%${literal(query)}%`} ${inCity} ${chosen}
        ) found
        WHERE "position" <= ${SEARCH_PER_BUSINESS}
        ORDER BY "createdAt" DESC LIMIT ${limit}`;
      return rows.map(({ id, kind, name, description, priceArs, businessName, slug, address, city, latitude, longitude }) =>
        ({ id, kind, name, description, priceArs, business: { businessName, slug, address, city, latitude, longitude } }));
    },
    async conversationPartners(userId) {
      const pairs = await db.message.groupBy({
        by: ['fromId', 'toId'], where: { OR: [{ fromId: userId }, { toId: userId }] }, _max: { createdAt: true },
      });
      pairs.sort((a, b) => b._max.createdAt!.getTime() - a._max.createdAt!.getTime());
      return [...new Set(pairs.map((p) => (p.fromId === userId ? p.toId : p.fromId)))];
    },
    async listThread(a, b, limit) {
      const latest = await db.message.findMany({
        where: { OR: [{ fromId: a, toId: b }, { fromId: b, toId: a }] }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit,
        select: { id: true, fromId: true, toId: true, kind: true, mime: true, createdAt: true },
      });
      const texts = await db.message.findMany({
        where: { id: { in: latest.filter((m) => m.kind === 'text').map((m) => m.id) } }, select: { id: true, payload: true },
      });
      const payloads = new Map(texts.map((m) => [m.id, m.payload]));
      return latest.reverse().map((m) => ({ ...m, payload: payloads.get(m.id) ?? '' })) as any;
    },
    async hasMessage(fromId, toId) { return Boolean(await db.message.findFirst({ where: { fromId, toId }, select: { id: true } })); },
    addBranch: (branch, max) => db.$transaction(async (tx) => {
      await lock(tx, branch.businessId);
      if ((await tx.branch.count({ where: { businessId: branch.businessId } })) >= max) return false;
      await tx.branch.create({ data: branch });
      return true;
    }),
    getChallenge: (phone, purpose) => db.smsChallenge.findUnique({ where: { phone_purpose: { phone, purpose } } }),
    async saveChallenge(phone, purpose, c) {
      await db.smsChallenge.upsert({ where: { phone_purpose: { phone, purpose } }, create: { phone, purpose, ...c }, update: c });
    },
    async updateChallenge(phone, purpose, previous, next) {
      const { codeHash, expiresAt, attempts, used, sentAt } = next;
      const result = await db.smsChallenge.updateMany({
        where: { phone, purpose, codeHash: previous.codeHash, attempts: previous.attempts, used: previous.used },
        data: { codeHash, expiresAt, attempts, used, sentAt },
      });
      return result.count === 1;
    },
  };
}
