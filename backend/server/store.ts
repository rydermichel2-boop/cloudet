import type { Challenge } from './sms-code.ts';
import type { BusinessData } from '../../shared/domain/accounts.ts';
import { monthKey, type PlanId } from '../../shared/domain/plans.ts';
import type { OrderStatus } from '../../shared/domain/activity.ts';
import type { Order, ServiceBooking } from '../../shared/domain/records.ts';
import { searchable, type Item, type ItemData, type SearchResult } from '../../shared/domain/catalog.ts';

export type Purpose = 'register' | 'reset';
export interface User { id: string; phone: string; email: string; passwordHash: string }
export type Business = BusinessData & { id: string; ownerId: string; plan: PlanId; paidUntil: Date | null };
export type StoredChallenge = Challenge & { sentAt: Date };

export type Owner = { customerId: string } | { businessId: string };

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
  /** Cuenta los del mismo tipo y guarda en un solo paso; devuelve false si ya se llegó a `max`. */
  createItem(item: Item, max: number): Promise<boolean>;
  listItems(businessId: string): Promise<Item[]>;
  findItem(businessId: string, id: string): Promise<Item | null>;
  updateItem(item: Item): Promise<void>;
  deleteItem(businessId: string, id: string): Promise<boolean>;
  searchItems(query: string, city: string, limit: number): Promise<SearchResult[]>;
  findBusinessById(id: string): Promise<Business | null>;
  findItemById(id: string): Promise<Item | null>;
  createOrder(order: Order): Promise<void>;
  findOrder(id: string): Promise<Order | null>;
  listOrders(owner: Owner): Promise<Order[]>;
  /** Devuelve false si el estado ya no es `from`. */
  setOrderStatus(id: string, from: OrderStatus, to: OrderStatus): Promise<boolean>;
  /** 'taken': el horario ya está reservado; 'full': el comercio llegó a `max` turnos ese mes. */
  createBooking(booking: ServiceBooking, max: number): Promise<'ok' | 'taken' | 'full'>;
  findBooking(id: string): Promise<ServiceBooking | null>;
  listBookings(owner: Owner): Promise<ServiceBooking[]>;
  /** El límite solo se controla al pasar el turno a otro mes. */
  updateBooking(previous: ServiceBooking, next: ServiceBooking, max: number): Promise<'ok' | 'stale' | 'taken' | 'full'>;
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
  const items = new Map<string, Item>();
  const ofBusiness = (businessId: string) => [...items.values()].filter((i) => i.businessId === businessId);
  const orders = new Map<string, Order>();
  const bookings = new Map<string, ServiceBooking>();
  const belongs = (record: { customerId: string; businessId: string }, owner: Owner) =>
    'customerId' in owner ? record.customerId === owner.customerId : record.businessId === owner.businessId;
  const booked = (businessId: string, month: string) => [...bookings.values()]
    .filter((b) => b.businessId === businessId && b.status !== 'cancelled' && monthKey(b.startsAt) === month).length;
  const taken = (booking: ServiceBooking) => [...bookings.values()].some((b) =>
    b.id !== booking.id && b.businessId === booking.businessId && b.status !== 'cancelled' &&
    b.startsAt.getTime() === booking.startsAt.getTime());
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
    async createItem(item, max) {
      if (ofBusiness(item.businessId).filter((i) => i.kind === item.kind).length >= max) return false;
      items.set(item.id, { ...item });
      return true;
    },
    async listItems(businessId) { return ofBusiness(businessId); },
    async findItem(businessId, id) { return ofBusiness(businessId).find((i) => i.id === id) ?? null; },
    async updateItem(item) { items.set(item.id, { ...item }); },
    async deleteItem(businessId, id) { return items.get(id)?.businessId === businessId && items.delete(id); },
    async searchItems(query, city, limit) {
      const results: SearchResult[] = [];
      for (const { businessId, ...item } of items.values()) {
        const shop = businesses.get(businessId)!;
        if (!searchable(`${item.name} ${item.description}`).includes(query)) continue;
        if (city && searchable(shop.city) !== city) continue;
        const { businessName, slug, address } = shop;
        results.push({ ...item, business: { businessName, slug, address, city: shop.city } });
      }
      return results.slice(0, limit);
    },
    async findBusinessById(id) { return businesses.get(id) ?? null; },
    async findItemById(id) { return items.get(id) ?? null; },
    async createOrder(order) { orders.set(order.id, order); },
    async findOrder(id) { return orders.get(id) ?? null; },
    async listOrders(owner) { return [...orders.values()].filter((o) => belongs(o, owner)); },
    async setOrderStatus(id, from, to) {
      const order = orders.get(id);
      if (order?.status !== from) return false;
      orders.set(id, { ...order, status: to });
      return true;
    },
    async createBooking(booking, max) {
      if (taken(booking)) return 'taken';
      if (booked(booking.businessId, monthKey(booking.startsAt)) >= max) return 'full';
      bookings.set(booking.id, booking);
      return 'ok';
    },
    async findBooking(id) { return bookings.get(id) ?? null; },
    async listBookings(owner) { return [...bookings.values()].filter((b) => belongs(b, owner)); },
    async updateBooking(previous, next, max) {
      if (bookings.get(previous.id) !== previous) return 'stale';
      if (next.status !== 'cancelled' && taken(next)) return 'taken';
      const month = monthKey(next.startsAt);
      if (month !== monthKey(previous.startsAt) && booked(next.businessId, month) >= max) return 'full';
      bookings.set(next.id, next);
      return 'ok';
    },
    async getChallenge(phone, purpose) { return challenges.get(`${purpose}:${phone}`) ?? null; },
    async saveChallenge(phone, purpose, challenge) { challenges.set(`${purpose}:${phone}`, challenge); },
    async updateChallenge(phone, purpose, previous, next) {
      if (challenges.get(`${purpose}:${phone}`) !== previous) return false;
      challenges.set(`${purpose}:${phone}`, next);
      return true;
    },
  };
}
