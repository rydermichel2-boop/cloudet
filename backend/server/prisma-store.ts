// SIN PROBAR: requiere `npm install` y `npx prisma generate`.
import { PrismaClient, Prisma } from '@prisma/client';
import { DuplicateError, type Store } from './store.ts';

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
  return {
    createUser: (data) => unique(db.user.create({ data })),
    findUserByPhone: (phone) => db.user.findUnique({ where: { phone } }),
    findUserById: (id) => db.user.findUnique({ where: { id } }),
    async setPassword(id, passwordHash) { await db.user.update({ where: { id }, data: { passwordHash } }); },
    async createSession(tokenHash, userId) { await db.session.create({ data: { tokenHash, userId } }); },
    async findSession(tokenHash) { return (await db.session.findUnique({ where: { tokenHash } }))?.userId ?? null; },
    async deleteSession(tokenHash) { await db.session.deleteMany({ where: { tokenHash } }); },
    async deleteUserSessions(userId) { await db.session.deleteMany({ where: { userId } }); },
    createBusiness: (data) => unique(db.business.create({ data })),
    findBusinessByOwner: (ownerId) => db.business.findUnique({ where: { ownerId } }),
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
