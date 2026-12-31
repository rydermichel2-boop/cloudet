// SIN PROBAR: requiere `npm install` y `npx prisma generate`.
import { PrismaClient, Prisma } from '@prisma/client';
import { searchable } from '../../shared/domain/catalog.ts';
import { monthKey } from '../../shared/domain/plans.ts';
import { DuplicateError, type Business, type Store } from './store.ts';

async function unique<T>(operation: Promise<T>): Promise<void> {
  try {
    await operation;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new DuplicateError(String((error.meta?.target as string[] | undefined)?.[0] ?? ''));
    }
    throw error;
  }
}

export function prismaStore(): Store {
  const db = new PrismaClient();
  const searchText = (i: { name: string; description: string }) => searchable(`${i.name} ${i.description}`);
  const literal = (value: string) => value.replace(/[\\%_]/g, '\\$&');
  const fields = { id: true, businessId: true, kind: true, name: true, description: true, priceArs: true } as const;
  const booked = (tx: Prisma.TransactionClient, businessId: string, month: string) =>
    tx.booking.count({ where: { businessId, month, status: { not: 'cancelled' } } });
  const lock = (tx: Prisma.TransactionClient, businessId: string) =>
    tx.$queryRaw`SELECT "id" FROM "Business" WHERE "id" = ${businessId} FOR UPDATE`;
  const taken = async (tx: Prisma.TransactionClient, b: { id: string; businessId: string; startsAt: Date }) =>
    (await tx.booking.count({ where: { id: { not: b.id }, businessId: b.businessId, startsAt: b.startsAt, status: { not: 'cancelled' } } })) > 0;
  return {
    createUser: (data) => unique(db.user.create({ data })),
    findUserByPhone: (phone) => db.user.findUnique({ where: { phone } }),
    findUserById: (id) => db.user.findUnique({ where: { id } }),
    async setPassword(id, passwordHash) { await db.user.update({ where: { id }, data: { passwordHash } }); },
    async createSession(tokenHash, userId) { await db.session.create({ data: { tokenHash, userId } }); },
    async findSession(tokenHash) { return (await db.session.findUnique({ where: { tokenHash } }))?.userId ?? null; },
    async deleteSession(tokenHash) { await db.session.deleteMany({ where: { tokenHash } }); },
    async deleteUserSessions(userId) { await db.session.deleteMany({ where: { userId } }); },
    createBusiness: (data) => unique(db.business.create({ data: { ...data, citySearch: searchable(data.city) } })),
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
    createBooking: (booking, max) => db.$transaction(async (tx) => {
      await lock(tx, booking.businessId);
      const month = monthKey(booking.startsAt);
      if (await taken(tx, booking)) return 'taken' as const;
      if ((await booked(tx, booking.businessId, month)) >= max) return 'full' as const;
      await tx.booking.create({ data: { ...booking, month } });
      return 'ok' as const;
    }),
    findBooking: (id) => db.booking.findUnique({ where: { id } }).then((b) => b && (({ month: _, ...rest }) => rest)(b)) as any,
    listBookings: (where) => db.booking.findMany({ where, orderBy: { startsAt: 'asc' } }).then((all) => all.map(({ month: _, ...rest }) => rest)) as any,
    updateBooking: (previous, next, max) => db.$transaction(async (tx) => {
      await lock(tx, next.businessId);
      if (next.status !== 'cancelled' && (await taken(tx, next))) return 'taken' as const;
      const month = monthKey(next.startsAt);
      if (month !== monthKey(previous.startsAt) && (await booked(tx, next.businessId, month)) >= max) return 'full' as const;
      const result = await tx.booking.updateMany({
        where: { id: previous.id, status: previous.status, startsAt: previous.startsAt },
        data: { status: next.status, startsAt: next.startsAt, month },
      });
      return result.count === 1 ? ('ok' as const) : ('stale' as const);
    }),
    async updateItem(item) { await db.item.update({ where: { id: item.id }, data: { ...item, searchText: searchText(item) } }); },
    async deleteItem(businessId, id) { return (await db.item.deleteMany({ where: { businessId, id } })).count === 1; },
    async searchItems(query, city, limit) {
      const found = await db.item.findMany({
        where: { searchText: { contains: literal(query) }, ...(city ? { business: { citySearch: city } } : {}) },
        select: { ...fields, business: { select: { businessName: true, slug: true, address: true, city: true } } },
        orderBy: { createdAt: 'desc' }, take: limit,
      });
      return found.map(({ businessId: _, ...result }) => result) as any;
    },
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
