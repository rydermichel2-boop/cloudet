import type { Challenge } from './sms-code.ts';
import type { BusinessData } from '../../shared/domain/accounts.ts';
import { monthKey, type PlanId } from '../../shared/domain/plans.ts';
import type { OrderStatus } from '../../shared/domain/activity.ts';
import type { Order, Review, ServiceBooking } from '../../shared/domain/records.ts';
import type { Branch, Message, Tables } from '../../shared/domain/extras.ts';
import { assignStaff, type StaffMember } from '../../shared/domain/staff.ts';
import type { MaybeLocation } from '../../shared/domain/geo.ts';
import { searchable, type Item, type ItemData, type SearchResult } from '../../shared/domain/catalog.ts';

export type Purpose = 'register' | 'reset';
export interface User { id: string; phone: string; email: string; passwordHash: string }
export type Business = BusinessData & { id: string; ownerId: string; plan: PlanId; paidUntil: Date | null; sellerLimit: number | null; latitude?: number | null; longitude?: number | null };
export type StoredChallenge = Challenge & { sentAt: Date };

export type Owner = { customerId: string } | { businessId: string };

/** `team`: empleados que pueden atender (vacío si el plan no es Premium). */
export interface SlotRules {
  max: number; team: StaffMember[]; requested: string | null;
  /** Solo al reservar: tope de turnos por venir del mismo cliente. */
  perCustomer?: { max: number; after: Date };
}
export type BookingResult = ServiceBooking | 'taken' | 'full' | 'limit';

/** Tablas simples, identificadas por `id`. */
export interface Table<T extends { id: string }> {
  /** Devuelve false si ya existe ese id. */
  insert(row: T): Promise<boolean>;
  get(id: string): Promise<T | null>;
  list(where?: Partial<T>): Promise<T[]>;
  update(id: string, patch: Partial<T>): Promise<void>;
  remove(id: string): Promise<boolean>;
}

/** Resultados que puede ocupar un mismo comercio en una búsqueda. */
export const SEARCH_PER_BUSINESS = 10;
export interface SearchOnly { itemIds: string[]; businessIds: string[] }

export class DuplicateError extends Error {
  field: string;
  constructor(field: string) { super(`duplicado: ${field}`); this.field = field; }
}

export interface Store {
  table<K extends keyof Tables>(name: K): Table<Tables[K]>;
  addAudit(adminId: string, action: string, businessId: string): Promise<void>;
  listPaidBusinesses(): Promise<Business[]>;
  listBusinesses(): Promise<Business[]>;
  createUser(user: User): Promise<void>;
  findUserByPhone(phone: string): Promise<User | null>;
  findUserById(id: string): Promise<User | null>;
  setPassword(userId: string, passwordHash: string): Promise<void>;
  createSession(tokenHash: string, userId: string): Promise<void>;
  findSession(tokenHash: string): Promise<string | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteUserSessions(userId: string): Promise<void>;
  createBusiness(business: Business): Promise<void>;
  setLocation(businessId: string, location: MaybeLocation): Promise<void>;
  findBusinessByOwner(ownerId: string): Promise<Business | null>;
  /** Cuenta los del mismo tipo y guarda en un solo paso; devuelve false si ya se llegó a `max`. */
  createItem(item: Item, max: number): Promise<boolean>;
  listItems(businessId: string): Promise<Item[]>;
  findItem(businessId: string, id: string): Promise<Item | null>;
  updateItem(item: Item): Promise<void>;
  deleteItem(businessId: string, id: string): Promise<boolean>;
  /** Los más nuevos primero, hasta SEARCH_PER_BUSINESS por comercio. `only` limita a esos ítems o comercios. */
  searchItems(query: string, city: string, limit: number, only?: SearchOnly): Promise<SearchResult[]>;
  /** Con quién hay mensajes, el más reciente primero. */
  conversationPartners(userId: string): Promise<string[]>;
  /** Últimos `limit` mensajes entre dos personas, en orden. Las fotos vienen sin contenido. */
  listThread(a: string, b: string, limit: number): Promise<Message[]>;
  hasMessage(fromId: string, toId: string): Promise<boolean>;
  /** Devuelve false si el comercio ya tiene `max` sucursales. */
  addBranch(branch: Branch, max: number): Promise<boolean>;
  findBusinessById(id: string): Promise<Business | null>;
  findItemById(id: string): Promise<Item | null>;
  createOrder(order: Order): Promise<void>;
  findOrder(id: string): Promise<Order | null>;
  listOrders(owner: Owner): Promise<Order[]>;
  /** Devuelve false si el estado ya no es `from`. */
  setOrderStatus(id: string, from: OrderStatus, to: OrderStatus): Promise<boolean>;
  /** Guarda el turno con su empleado. 'taken': sin lugar a esa hora; 'full': tope mensual. */
  createBooking(booking: ServiceBooking, rules: SlotRules): Promise<BookingResult>;
  findBooking(id: string): Promise<ServiceBooking | null>;
  listBookings(owner: Owner): Promise<ServiceBooking[]>;
  /** Cambia el horario. El tope solo se controla al pasar a otro mes. */
  moveBooking(previous: ServiceBooking, startsAt: Date, rules: SlotRules): Promise<BookingResult | 'stale'>;
  /** Terminar o cancelar. Devuelve false si el turno cambió mientras tanto. */
  setBookingStatus(previous: ServiceBooking, status: ServiceBooking['status']): Promise<boolean>;
  setPlan(businessId: string, plan: PlanId, paidUntil: Date | null): Promise<void>;
  /** Devuelve false si el comercio ya tiene `max` empleados activos. */
  addStaff(member: StaffMember, max: number): Promise<boolean>;
  findBusinessBySlug(slug: string): Promise<Business | null>;
  /** Cambia el tope y lo registra en la auditoría en un solo paso. */
  setSellerLimit(businessId: string, limit: number, adminId: string): Promise<void>;
  listStaff(businessId: string): Promise<StaffMember[]>;
  /** 'busy': tiene turnos agendados desde `now`. */
  removeStaff(businessId: string, id: string, now: Date): Promise<'ok' | 'busy' | 'missing'>;
  /** Una reseña por cliente y comercio: guardar de nuevo la reemplaza. */
  saveReview(review: Review): Promise<void>;
  deleteReview(businessId: string, customerId: string): Promise<boolean>;
  listReviews(businessId: string): Promise<Review[]>;
  addFavorite(userId: string, businessId: string): Promise<void>;
  removeFavorite(userId: string, businessId: string): Promise<void>;
  listFavorites(userId: string): Promise<string[]>;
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
  const audit: object[] = [];
  const reviews = new Map<string, Review>();
  const favorites = new Map<string, Set<string>>();
  const staff = new Map<string, StaffMember & { active: boolean }>();
  const sameTime = (booking: ServiceBooking, startsAt: Date) => [...bookings.values()].filter((b) =>
    b.id !== booking.id && b.businessId === booking.businessId && b.status !== 'cancelled' &&
    b.startsAt.getTime() === startsAt.getTime());
  const tables = new Map<string, Map<string, any>>();
  function table(name: string): Table<any> {
    const rows = tables.get(name) ?? tables.set(name, new Map()).get(name)!;
    return {
      async insert(row) { if (rows.has(row.id)) return false; rows.set(row.id, { ...row }); return true; },
      async get(id) { return rows.get(id) ?? null; },
      async list(where = {}) { return [...rows.values()].filter((r) => Object.entries(where).every(([k, v]) => r[k] === v)); },
      async update(id, patch) { if (rows.has(id)) rows.set(id, { ...rows.get(id), ...patch }); },
      async remove(id) { return rows.delete(id); },
    };
  }
  return {
    table: table as Store['table'],
    async addAudit(adminId, action, businessId) { audit.push({ adminId, action, businessId }); },
    async listBusinesses() { return [...businesses.values()].sort((a, b) => a.businessName.localeCompare(b.businessName, 'es')); },
    async listPaidBusinesses() { return [...businesses.values()].filter((b) => b.plan !== 'free'); },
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
    async setLocation(id, location) { const b = businesses.get(id); if (b) businesses.set(id, { ...b, ...location }); },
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
    async searchItems(query, city, limit, only) {
      const results: SearchResult[] = [];
      const perBusiness = new Map<string, number>();
      for (const { businessId, ...item } of [...items.values()].reverse()) {
        const shop = businesses.get(businessId)!;
        if (only && !only.itemIds.includes(item.id) && !only.businessIds.includes(businessId)) continue;
        const used = perBusiness.get(businessId) ?? 0;
        if (used >= SEARCH_PER_BUSINESS) continue;
        if (!searchable(`${item.name} ${item.description}`).includes(query)) continue;
        if (city && searchable(shop.city) !== city) continue;
        const { businessName, slug, address, latitude = null, longitude = null } = shop;
        results.push({ ...item, business: { businessName, slug, address, city: shop.city, latitude, longitude } });
        perBusiness.set(businessId, used + 1);
      }
      return results.slice(0, limit);
    },
    async conversationPartners(userId) {
      const mine = [...(tables.get('message')?.values() ?? [])].filter((m) => m.fromId === userId || m.toId === userId);
      mine.sort((a, b) => b.createdAt - a.createdAt);
      return [...new Set<string>(mine.map((m) => (m.fromId === userId ? m.toId : m.fromId)))];
    },
    async listThread(a, b, limit) {
      return [...(tables.get('message')?.values() ?? [])]
        .filter((m) => (m.fromId === a && m.toId === b) || (m.fromId === b && m.toId === a))
        .sort((x, y) => x.createdAt - y.createdAt).slice(-limit)
        .map((m) => (m.kind === 'text' ? m : { ...m, payload: '' }));
    },
    async hasMessage(fromId, toId) { return [...(tables.get('message')?.values() ?? [])].some((m) => m.fromId === fromId && m.toId === toId); },
    async addBranch(branch, max) {
      const rows = tables.get('branch') ?? tables.set('branch', new Map()).get('branch')!;
      if ([...rows.values()].filter((b) => b.businessId === branch.businessId).length >= max) return false;
      rows.set(branch.id, { ...branch });
      return true;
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
    async createBooking(booking, { max, team, requested, perCustomer }) {
      if (perCustomer && [...bookings.values()].filter((b) => b.businessId === booking.businessId &&
        b.customerId === booking.customerId && b.status === 'scheduled' && b.startsAt > perCustomer.after).length >= perCustomer.max) return 'limit';
      const slot = assignStaff(team, sameTime(booking, booking.startsAt), requested);
      if (!slot) return 'taken';
      if (booked(booking.businessId, monthKey(booking.startsAt)) >= max) return 'full';
      const saved = { ...booking, ...slot };
      bookings.set(saved.id, saved);
      return saved;
    },
    async findBooking(id) { return bookings.get(id) ?? null; },
    async listBookings(owner) { return [...bookings.values()].filter((b) => belongs(b, owner)); },
    async moveBooking(previous, startsAt, { max, team, requested }) {
      if (bookings.get(previous.id) !== previous) return 'stale';
      const slot = assignStaff(team, sameTime(previous, startsAt), requested);
      if (!slot) return 'taken';
      const month = monthKey(startsAt);
      if (month !== monthKey(previous.startsAt) && booked(previous.businessId, month) >= max) return 'full';
      const next = { ...previous, ...slot, startsAt };
      bookings.set(next.id, next);
      return next;
    },
    async setBookingStatus(previous, status) {
      if (bookings.get(previous.id) !== previous) return false;
      bookings.set(previous.id, { ...previous, status });
      return true;
    },
    async setPlan(businessId, plan, paidUntil) {
      const shop = businesses.get(businessId);
      if (shop) businesses.set(businessId, { ...shop, plan, paidUntil });
    },
    async addStaff(member, max) {
      if ([...staff.values()].filter((m) => m.businessId === member.businessId && m.active && (m.branchId ?? null) === (member.branchId ?? null)).length >= max) return false;
      staff.set(member.id, { ...member, active: true });
      return true;
    },
    async findBusinessBySlug(slug) { return [...businesses.values()].find((b) => b.slug === slug) ?? null; },
    async setSellerLimit(businessId, limit, adminId) {
      const shop = businesses.get(businessId);
      if (!shop) return;
      audit.push({ adminId, action: 'sellerLimit', businessId, before: shop.sellerLimit, after: limit });
      businesses.set(businessId, { ...shop, sellerLimit: limit });
    },
    async listStaff(businessId) {
      return [...staff.values()].filter((m) => m.businessId === businessId && m.active).map(({ active: _, ...m }) => m);
    },
    async removeStaff(businessId, id, now) {
      const member = staff.get(id);
      if (!member?.active || member.businessId !== businessId) return 'missing';
      if ([...bookings.values()].some((b) => b.staffId === id && b.status === 'scheduled' && b.startsAt >= now)) return 'busy';
      staff.set(id, { ...member, active: false });
      return 'ok';
    },
    async saveReview(review) { reviews.set(`${review.businessId}:${review.customerId}`, review); },
    async deleteReview(businessId, customerId) { return reviews.delete(`${businessId}:${customerId}`); },
    async listReviews(businessId) { return [...reviews.values()].filter((r) => r.businessId === businessId); },
    async addFavorite(userId, businessId) { favorites.set(userId, (favorites.get(userId) ?? new Set()).add(businessId)); },
    async removeFavorite(userId, businessId) { favorites.get(userId)?.delete(businessId); },
    async listFavorites(userId) { return [...(favorites.get(userId) ?? [])]; },
    async getChallenge(phone, purpose) { return challenges.get(`${purpose}:${phone}`) ?? null; },
    async saveChallenge(phone, purpose, challenge) { challenges.set(`${purpose}:${phone}`, challenge); },
    async updateChallenge(phone, purpose, previous, next) {
      if (challenges.get(`${purpose}:${phone}`) !== previous) return false;
      challenges.set(`${purpose}:${phone}`, next);
      return true;
    },
  };
}
