import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { upgradeToBusiness } from '../../shared/domain/accounts.ts';
import { searchable, type Item, type ItemKind } from '../../shared/domain/catalog.ts';
import { effectivePlan, PLANS } from '../../shared/domain/plans.ts';
import { activityRoutes, type Route } from './activity-routes.ts';
import { socialRoutes } from './social-routes.ts';
import { chatRoutes } from './chat-routes.ts';
import { adminRoutes } from './admin-routes.ts';
import { commerceRoutes } from './commerce-routes.ts';
import { planRoutes } from './plan-routes.ts';
import { featuredStatus } from '../../shared/domain/extras.ts';
import { createLimiter } from './limits.ts';
import { withPlaces } from './places.ts';
import { createChallenge, verifyCode } from './sms-code.ts';
import { DuplicateError, type Purpose, type Store, type User } from './store.ts';
import * as check from './validate.ts';
import { HttpError } from './validate.ts';

export interface Deps {
  store: Store;
  secret: string;
  sendSms: (phone: string, message: string) => Promise<void>;
  now?: () => Date;
  /** Prefijos a los que se mandan códigos (+54). Vacío: a cualquiera. */
  smsCountries?: string[];
  /** Números (verificados por SMS) del dueño de la app. */
  adminPhones?: string[];
  /** 32 bytes para cifrar los mensajes. */
  messageKey?: Buffer;
  /** true si hay un proxy inverso delante que agrega X-Forwarded-For. */
  trustProxy?: boolean;
}

const RESEND_SECONDS = 60;
// Se verifica contra esto cuando el número no tiene cuenta, para tardar lo mismo.
const NO_ACCOUNT_HASH = `${'0'.repeat(32)}:${'0'.repeat(128)}`;
const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

async function hashPassword(value: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(value, salt, 64)).toString('hex')}`;
}
async function passwordMatches(value: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await derive(value, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

async function readBody(request: IncomingMessage, maxBytes = 10_000): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, 'El pedido es demasiado grande.');
    chunks.push(chunk);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch { /* cae en el error de abajo */ }
  throw new HttpError(400, 'El formato del pedido no es válido.');
}

export function createApp({ store, secret, sendSms, now = () => new Date(), adminPhones = [], messageKey, trustProxy = false, smsCountries = [] }: Deps) {
  const limiter = createLimiter(now);
  // Se toma la última entrada: es la que agrega el proxy propio; las anteriores las puede inventar el cliente.
  const clientIp = (request: IncomingMessage) =>
    (trustProxy && String(request.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim()) || request.socket.remoteAddress || '';

  async function session(userId: string) {
    const token = randomBytes(32).toString('base64url');
    await store.createSession(tokenHash(token), userId);
    return token;
  }

  async function requireUser(request: IncomingMessage): Promise<{ user: User; hash: string }> {
    const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    const hash = token ? tokenHash(token) : '';
    const userId = token ? await store.findSession(hash) : null;
    const user = userId ? await store.findUserById(userId) : null;
    if (!user) throw new HttpError(401, 'Iniciá sesión para continuar.');
    if (!limiter.take('requestsPerUser', user.id)) throw new HttpError(429, 'Demasiados pedidos seguidos. Esperá un minuto.');
    return { user, hash };
  }

  async function consumeCode(phone: string, purpose: Purpose, code: string) {
    const previous = await store.getChallenge(phone, purpose);
    if (previous) {
      const result = verifyCode(previous, code, secret, now());
      const saved = await store.updateChallenge(phone, purpose, previous, { ...result.challenge, sentAt: previous.sentAt });
      if (saved && result.ok) return;
    }
    throw new HttpError(400, 'El código no es válido o venció.');
  }

  async function requireBusiness(request: IncomingMessage) {
    const { user } = await requireUser(request);
    const business = await store.findBusinessByOwner(user.id);
    if (!business) throw new HttpError(403, 'Necesitás una cuenta de comercio.');
    return business;
  }

  async function requireItem(request: IncomingMessage, id: string) {
    const business = await requireBusiness(request);
    const item = await store.findItem(business.id, id);
    if (!item) throw new HttpError(404, 'No encontramos ese producto o servicio.');
    return item;
  }

  const profile = async (user: User) => {
    const business = await store.findBusinessByOwner(user.id);
    return { id: user.id, phone: user.phone, email: user.email, type: business ? 'business' : 'person', business, isAdmin: adminPhones.includes(user.phone) };
  };

  const context = { store, limiter, now, readBody, requireUser, requireBusiness, adminPhones, messageKey };

  const routes: Record<string, Route> = {
    ...adminRoutes(context),
    ...chatRoutes(context),
    ...commerceRoutes(context),
    ...planRoutes(context),
    ...socialRoutes({ store, now, readBody, requireUser }),
    ...activityRoutes({ store, now, readBody, requireUser, requireBusiness }),

    // Consulta la base: si no responde, el chequeo de salud falla.
    'GET /api/health': async () => {
      await store.findSession('health');
      return [200, { ok: true }];
    },

    'POST /api/auth/sms': async (request) => {
      const body = await readBody(request);
      const phone = check.phone(body);
      const purpose = body.purpose === 'reset' ? 'reset' : 'register';
      if (smsCountries.length && !smsCountries.some((prefix) => phone.startsWith(prefix))) {
        throw new HttpError(400, 'Por ahora no enviamos códigos a números de ese país.');
      }
      const last = await store.getChallenge(phone, purpose);
      if (last && now().getTime() - last.sentAt.getTime() < RESEND_SECONDS * 1000) {
        throw new HttpError(429, 'Esperá un minuto antes de pedir otro código.');
      }
      const ip = clientIp(request);
      if (limiter.full('smsPerPhone', phone) || limiter.full('smsPerIp', ip)) {
        throw new HttpError(429, 'Pediste demasiados códigos. Probá más tarde.');
      }
      limiter.add('smsPerPhone', phone);
      limiter.add('smsPerIp', ip);
      const exists = Boolean(await store.findUserByPhone(phone));
      const { code, challenge } = createChallenge(secret, now());
      await store.saveChallenge(phone, purpose, { ...challenge, sentAt: now() });
      // Misma respuesta exista o no la cuenta, para no revelar quién está registrado.
      // No se espera el envío: así ni la demora ni una falla revelan si el número tiene cuenta.
      if (purpose === 'register' ? !exists : exists) {
        void sendSms(phone, `Tu código de tousapp es ${code}`).catch((error) => console.error((error as Error).message));
      }
      return [202, { ok: true }];
    },

    'POST /api/auth/register': async (request) => {
      const body = await readBody(request);
      const data = { phone: check.phone(body), email: check.email(body), password: check.password(body) };
      await consumeCode(data.phone, 'register', check.text(body, 'code', 6));
      const user: User = { id: randomUUID(), phone: data.phone, email: data.email, passwordHash: await hashPassword(data.password) };
      await store.createUser(user);
      return [201, { token: await session(user.id), user: await profile(user) }];
    },

    'POST /api/auth/login': async (request) => {
      const body = await readBody(request);
      const phone = check.phone(body);
      const password = check.password(body);
      const ip = clientIp(request);
      const tooMany = () => new HttpError(429, 'Demasiados intentos. Probá más tarde.');
      // El intento se cuenta antes de verificar la contraseña: probar muchas a la vez no esquiva el límite.
      if (limiter.full('loginFailuresPerIp', ip) || !limiter.take('loginFailuresPerPhone', phone)) throw tooMany();
      limiter.add('loginFailuresPerIp', ip);
      const user = await store.findUserByPhone(phone);
      const matches = await passwordMatches(password, user?.passwordHash ?? NO_ACCOUNT_HASH);
      if (!user || !matches) throw new HttpError(401, 'Número o contraseña incorrectos.');
      limiter.clear('loginFailuresPerPhone', phone);
      limiter.refund('loginFailuresPerIp', ip);
      return [200, { token: await session(user.id), user: await profile(user) }];
    },

    'POST /api/auth/reset': async (request) => {
      const body = await readBody(request);
      const phone = check.phone(body);
      const password = check.password(body);
      await consumeCode(phone, 'reset', check.text(body, 'code', 6));
      const user = await store.findUserByPhone(phone);
      if (!user) throw new HttpError(400, 'El código no es válido o venció.');
      await store.setPassword(user.id, await hashPassword(password));
      await store.deleteUserSessions(user.id);
      limiter.clear('loginFailuresPerPhone', phone);
      return [200, { token: await session(user.id) }];
    },

    'POST /api/auth/logout': async (request) => {
      const { hash } = await requireUser(request);
      await store.deleteSession(hash);
      return [200, { ok: true }];
    },

    'GET /api/me': async (request) => [200, await profile((await requireUser(request)).user)],

    'PATCH /api/admin/businesses/:id': async (request, slug) => {
      const { user } = await requireUser(request);
      if (!adminPhones.includes(user.phone)) throw new HttpError(403, 'No tenés permiso para hacer esto.');
      const { sellerLimit } = await readBody(request);
      const min = PLANS.premium.maxSellersPerBranch;
      if (typeof sellerLimit !== 'number' || !Number.isInteger(sellerLimit) || sellerLimit < min || sellerLimit > 1000) {
        throw new HttpError(400, `El tope debe ser un número entre ${min} y 1000.`);
      }
      const shop = await store.findBusinessBySlug(slug);
      if (!shop) throw new HttpError(404, 'No encontramos ese comercio.');
      await store.setSellerLimit(shop.id, sellerLimit, user.id);
      return [200, { slug, sellerLimit }];
    },

    'POST /api/me/business': async (request) => {
      const { user } = await requireUser(request);
      const data = check.business(await readBody(request));
      if (await store.findBusinessByOwner(user.id)) throw new HttpError(409, 'Tu cuenta ya es de comercio.');
      try { upgradeToBusiness({ type: 'person', phone: user.phone, email: user.email }, data); }
      catch (error) { throw new HttpError(400, (error as Error).message); }
      await store.createBusiness({ ...data, id: randomUUID(), ownerId: user.id, plan: 'free', paidUntil: null, sellerLimit: null });
      return [201, await profile(user)];
    },

    'GET /api/me/items': async (request) => {
      const business = await requireBusiness(request);
      const plan = effectivePlan(business.plan, business.paidUntil, now());
      const items = await store.listItems(business.id);
      const usage = (kind: ItemKind, max: number) => ({
        used: items.filter((i) => i.kind === kind).length,
        max: Number.isFinite(max) ? max : null,
      });
      return [200, { items, plan, products: usage('product', PLANS[plan].maxProducts), services: usage('service', PLANS[plan].maxServices) }];
    },

    'POST /api/me/items': async (request) => {
      const business = await requireBusiness(request);
      const item: Item = { ...check.item(await readBody(request)), id: randomUUID(), businessId: business.id };
      const plan = effectivePlan(business.plan, business.paidUntil, now());
      const [max, label] = item.kind === 'product'
        ? [PLANS[plan].maxProducts, 'productos'] : [PLANS[plan].maxServices, 'servicios'];
      if (!(await store.createItem(item, max))) {
        throw new HttpError(403, `Llegaste al límite de ${max} ${label} de tu plan.`);
      }
      return [201, item];
    },

    'PUT /api/me/items/:id': async (request, id) => {
      const current = await requireItem(request, id);
      const item: Item = { ...check.item(await readBody(request)), id: current.id, businessId: current.businessId };
      // Cambiar el tipo permitiría saltear el límite.
      if (item.kind !== current.kind) throw new HttpError(400, 'No se puede cambiar un producto por un servicio ni al revés.');
      await store.updateItem(item);
      return [200, item];
    },

    'DELETE /api/me/items/:id': async (request, id) => {
      const business = await requireBusiness(request);
      if (!(await store.deleteItem(business.id, id))) throw new HttpError(404, 'No encontramos ese producto o servicio.');
      return [200, { ok: true }];
    },

    'GET /api/search': async (request) => {
      await requireUser(request);
      const params = new URL(request.url!, 'http://localhost').searchParams;
      const query = searchable(params.get('q') ?? '');
      if (query.length < 2 || query.length > 100) throw new HttpError(400, 'Escribí qué producto o servicio buscás.');
      const here = check.queryLocation(params);
      const city = searchable(params.get('city') ?? '');
      const paid = (await store.table('featured').list({ status: 'active' })).filter((f) => featuredStatus(f, now()) === 'active');
      const only = { itemIds: paid.flatMap((f) => f.itemId ?? []), businessIds: paid.filter((f) => !f.itemId).map((f) => f.businessId) };
      const items = new Set(only.itemIds);
      const slugs = new Set<string>();
      for (const id of only.businessIds) slugs.add((await store.findBusinessById(id))?.slug ?? '');
      // Los destacados se buscan aparte: publicaciones más nuevas no pueden dejarlos afuera.
      const featured = paid.length ? await store.searchItems(query, city, 500, only) : [];
      const newest = await store.searchItems(query, city, 500);
      const found = [...new Map([...featured, ...newest].map((r) => [r.id, r])).values()];
      const results = await withPlaces(store, found.map((r) => ({ ...r, featured: items.has(r.id) || slugs.has(r.business.slug) })), here, now());
      // Destacados primero; después, lo más cercano. Sin ubicación marcada, al final.
      results.sort((x, y) => Number(y.featured) - Number(x.featured) || (x.distanceKm ?? Number.MAX_VALUE) - (y.distanceKm ?? Number.MAX_VALUE));
      return [200, { results: results.slice(0, 50).map((r) => ({ ...r, distanceKm: r.distanceKm === null ? null : Math.round(r.distanceKm * 10) / 10 })) }];
    },
  };

  const duplicates: Record<string, string> = {
    phone: 'Ese número ya está registrado.', email: 'Ese mail ya está registrado.',
    slug: 'Ese enlace ya está en uso.', ownerId: 'Tu cuenta ya es de comercio.',
  };

  return createServer(async (request: IncomingMessage, response: ServerResponse) => {
    let result: [number, unknown, string?];
    try {
      const path = request.url?.split('?')[0] ?? '';
      const [, base, id, action = ''] = path.match(
        /^(\/api\/(?:me\/(?:items|staff|coupons|featured|branches)|admin\/(?:businesses|featured|plans)|orders|bookings|favorites|businesses|contacts(?!\/sync$)|blocks|messages))\/([\w-]+)(\/status|\/reviews?|\/calendar\.ics|\/image)?$/,
      ) ?? [];
      const route = routes[`${request.method} ${id ? `${base}/:id${action}` : path}`];
      result = route ? await route(request, id ?? '') : [404, { error: 'No existe esa ruta.' }];
    } catch (error) {
      if (error instanceof HttpError) result = [error.status, { error: error.message }];
      else if (error instanceof DuplicateError) result = [409, { error: duplicates[error.field] ?? 'Ese dato ya está en uso.' }];
      else {
        console.error(error);
        result = [500, { error: 'Algo salió mal. Probá de nuevo.' }];
      }
    }
    const [status, payload, type] = result;
    response.writeHead(status, {
      'content-type': type ?? 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    });
    response.end(type ? String(payload) : JSON.stringify(payload));
  });
}
