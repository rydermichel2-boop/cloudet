import { randomUUID } from 'node:crypto';
import { matchContacts, normalizePhone } from '../../shared/domain/accounts.ts';
import type { Message } from '../../shared/domain/extras.ts';
import type { Route } from './activity-routes.ts';
import { query, type Context } from './context.ts';
import { decrypt, encrypt } from './crypto.ts';
import * as check from './validate.ts';
import { HttpError } from './validate.ts';

const MAX_IMAGE = 2_000_000;
const signatures: Record<string, (b: Buffer) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/png': (b) => b.subarray(0, 4).toString('hex') === '89504e47',
  'image/webp': (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
};

export function chatRoutes(context: Context): Record<string, Route> {
  const { store, limiter, now, readBody, requireUser, messageKey } = context;
  const contacts = store.table('contact');
  const blocks = store.table('block');
  const messages = store.table('message');

  const isBlocked = async (a: string, b: string) => Boolean((await blocks.get(`${a}:${b}`)) ?? (await blocks.get(`${b}:${a}`)));
  const addContact = (userId: string, contactId: string) => contacts.insert({ id: `${userId}:${contactId}`, userId, contactId });
  async function person(id: string) {
    const user = await store.findUserById(id);
    if (!user) throw new HttpError(404, 'No encontramos a esa persona.');
    return user;
  }
  const describe = async (id: string) => {
    const business = await store.findBusinessByOwner(id);
    const user = await store.findUserById(id);
    // El teléfono de un comercio no se muestra: se puede agregar sin conocer su número.
    return { id, phone: business ? undefined : user?.phone, business: business && { businessName: business.businessName, slug: business.slug } };
  };
  const key = () => {
    if (!messageKey) throw new HttpError(503, 'El chat no está configurado.');
    return messageKey;
  };
  const context_ = (m: Pick<Message, 'id' | 'fromId' | 'toId'>) => `${m.id}:${m.fromId}:${m.toId}`;

  return {
    // La agenda no se guarda: solo quedan los contactos que tienen cuenta.
    'POST /api/contacts/sync': async (request) => {
      const { user } = await requireUser(request);
      const { phones } = await readBody(request, 100_000);
      if (!Array.isArray(phones) || phones.length > 2000 || phones.some((p) => typeof p !== 'string')) {
        throw new HttpError(400, 'Revisá la lista de números.');
      }
      // Frena el uso de la sincronización para averiguar quién está registrado.
      if (limiter.full('contactSyncPerUser', user.id)) throw new HttpError(429, 'Sincronizaste muchas veces. Probá más tarde.');
      limiter.add('contactSyncPerUser', user.id);
      const found = [];
      for (const raw of phones as string[]) {
        try { found.push(await store.findUserByPhone(normalizePhone(raw))); } catch { /* sin código de país */ }
      }
      const users = found.flatMap((u) => (u && u.id !== user.id ? [u] : []));
      const blocked = new Set<string>();
      for (const other of users) if (await isBlocked(user.id, other.id)) blocked.add(other.id);
      const ids = matchContacts(phones as string[], users, blocked);
      for (const id of new Set(ids)) await addContact(user.id, id);
      return [200, { added: new Set(ids).size }];
    },

    'GET /api/contacts': async (request) => {
      const { user } = await requireUser(request);
      const visible = [];
      for (const { contactId } of await contacts.list({ userId: user.id })) {
        if (!(await isBlocked(user.id, contactId))) visible.push(await describe(contactId));
      }
      return [200, { contacts: visible }];
    },

    'PUT /api/contacts/:id': async (request, slug) => {
      const { user } = await requireUser(request);
      const shop = await store.findBusinessBySlug(slug);
      if (!shop || shop.ownerId === user.id) throw new HttpError(404, 'No encontramos ese comercio.');
      await addContact(user.id, shop.ownerId);
      return [200, { id: shop.ownerId }];
    },

    'PUT /api/blocks/:id': async (request, id) => {
      const { user } = await requireUser(request);
      if ((await person(id)).id === user.id) throw new HttpError(400, 'No podés bloquearte.');
      await blocks.insert({ id: `${user.id}:${id}`, userId: user.id, blockedId: id });
      return [200, { ok: true }];
    },

    'DELETE /api/blocks/:id': async (request, id) => {
      const { user } = await requireUser(request);
      await blocks.remove(`${user.id}:${id}`);
      return [200, { ok: true }];
    },

    'POST /api/reports': async (request) => {
      const { user } = await requireUser(request);
      const body = await readBody(request);
      const reported = await person(check.text(body, 'userId'));
      await store.table('report').insert({
        id: randomUUID(), reporterId: user.id, reportedId: reported.id, reason: check.text(body, 'reason', 1000), createdAt: now(),
      });
      return [201, { ok: true }];
    },

    // Sin esto, un comercio no tiene cómo enterarse de quién le escribió.
    'GET /api/conversations': async (request) => {
      const { user } = await requireUser(request);
      const conversations = [];
      for (const id of await store.conversationPartners(user.id)) {
        if (!(await isBlocked(user.id, id))) conversations.push(await describe(id));
      }
      return [200, { conversations }];
    },

    'POST /api/messages': async (request) => {
      const { user } = await requireUser(request);
      const secret = key();
      if (!limiter.take('messagesPerUser', user.id)) throw new HttpError(429, 'Mandaste muchos mensajes seguidos. Esperá un minuto.');
      const body = await readBody(request, 3_000_000);
      const to = await person(check.text(body, 'to'));
      const allowed = to.id !== user.id && !(await isBlocked(user.id, to.id)) && (
        Boolean(await store.findBusinessByOwner(to.id)) ||
        Boolean(await contacts.get(`${user.id}:${to.id}`)) ||
        (await store.hasMessage(to.id, user.id))
      );
      if (!allowed) throw new HttpError(403, 'No podés enviarle mensajes a esta persona.');

      let kind: Message['kind'] = 'text';
      let mime: string | null = null;
      let data: Buffer;
      if (body.image !== undefined) {
        kind = 'image';
        mime = String(body.mime);
        data = Buffer.from(String(body.image), 'base64');
        if (!Object.hasOwn(signatures, mime) || !signatures[mime](data) || data.length > MAX_IMAGE) {
          throw new HttpError(400, 'La foto debe ser JPG, PNG o WebP de hasta 2 MB.');
        }
        if (!limiter.take('photosPerUser', user.id)) throw new HttpError(429, 'Llegaste al máximo de fotos por día.');
      } else {
        data = Buffer.from(check.text(body, 'text', 2000));
      }
      const base = { id: randomUUID(), fromId: user.id, toId: to.id };
      await messages.insert({ ...base, kind, mime, payload: encrypt(secret, data, context_(base)), createdAt: now() });
      return [201, { id: base.id }];
    },

    'GET /api/messages': async (request) => {
      const { user } = await requireUser(request);
      const other = query(request).get('with') ?? '';
      const secret = key();
      // Solo se consultan las conversaciones de quien tiene la sesión. Las fotos se piden de a una.
      const thread = await store.listThread(user.id, other, 100);
      return [200, {
        messages: thread.map((m) => ({
          id: m.id, from: m.fromId, createdAt: m.createdAt, kind: m.kind,
          ...(m.kind === 'text' ? { text: decrypt(secret, m.payload, context_(m)).toString() } : { mime: m.mime }),
        })),
      }];
    },

    'GET /api/messages/:id/image': async (request, id) => {
      const { user } = await requireUser(request);
      const m = await messages.get(id);
      if (m?.kind !== 'image' || (m.fromId !== user.id && m.toId !== user.id)) throw new HttpError(404, 'No encontramos esa foto.');
      return [200, { mime: m.mime, image: decrypt(key(), m.payload, context_(m)).toString('base64') }];
    },
  };
}
