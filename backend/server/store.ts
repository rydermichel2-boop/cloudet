import type { Challenge } from './sms-code.ts';
import type { BusinessData } from '../../shared/domain/accounts.ts';

export type Purpose = 'register' | 'reset';
export interface User { id: string; phone: string; email: string; passwordHash: string }
export type Business = BusinessData & { id: string; ownerId: string };
export type StoredChallenge = Challenge & { sentAt: Date };

export class DuplicateError extends Error {
  field: string;
  constructor(field: string) { super(`duplicado: ${field}`); this.field = field; }
}

export interface Store {
  createUser(user: User): Promise<void>;
  findUserByPhone(phone: string): Promise<User | null>;
  findUserById(id: string): Promise<User | null>;
  setPassword(userId: string, passwordHash: string): Promise<void>;
  createSession(tokenHash: string, userId: string): Promise<void>;
  findSession(tokenHash: string): Promise<string | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteUserSessions(userId: string): Promise<void>;
  createBusiness(business: Business): Promise<void>;
  findBusinessByOwner(ownerId: string): Promise<Business | null>;
  getChallenge(phone: string, purpose: Purpose): Promise<StoredChallenge | null>;
  saveChallenge(phone: string, purpose: Purpose, challenge: StoredChallenge): Promise<void>;
  /** Solo guarda si nadie más la modificó; devuelve false en caso contrario. */
  updateChallenge(phone: string, purpose: Purpose, previous: StoredChallenge, next: StoredChallenge): Promise<boolean>;
}

/** Para pruebas y desarrollo: los datos se pierden al reiniciar. */
export function memoryStore(): Store {
  const users = new Map<string, User>();
  const sessions = new Map<string, string>();
  const businesses = new Map<string, Business>();
  const challenges = new Map<string, StoredChallenge>();
  return {
    async createUser(user) {
      for (const other of users.values()) {
        if (other.phone === user.phone) throw new DuplicateError('phone');
        if (other.email === user.email) throw new DuplicateError('email');
      }
      users.set(user.id, { ...user });
    },
    async findUserByPhone(phone) { return [...users.values()].find((u) => u.phone === phone) ?? null; },
    async findUserById(id) { return users.get(id) ?? null; },
    async setPassword(id, passwordHash) { const u = users.get(id); if (u) users.set(id, { ...u, passwordHash }); },
    async createSession(hash, userId) { sessions.set(hash, userId); },
    async findSession(hash) { return sessions.get(hash) ?? null; },
    async deleteSession(hash) { sessions.delete(hash); },
    async deleteUserSessions(userId) { for (const [h, id] of sessions) if (id === userId) sessions.delete(h); },
    async createBusiness(business) {
      for (const other of businesses.values()) {
        if (other.slug === business.slug) throw new DuplicateError('slug');
        if (other.ownerId === business.ownerId) throw new DuplicateError('ownerId');
      }
      businesses.set(business.id, { ...business });
    },
    async findBusinessByOwner(ownerId) { return [...businesses.values()].find((b) => b.ownerId === ownerId) ?? null; },
    async getChallenge(phone, purpose) { return challenges.get(`${purpose}:${phone}`) ?? null; },
    async saveChallenge(phone, purpose, challenge) { challenges.set(`${purpose}:${phone}`, challenge); },
    async updateChallenge(phone, purpose, previous, next) {
      if (challenges.get(`${purpose}:${phone}`) !== previous) return false;
      challenges.set(`${purpose}:${phone}`, next);
      return true;
    },
  };
}
