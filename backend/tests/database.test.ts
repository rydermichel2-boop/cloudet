// Casos que dependen de la base: duplicados, concurrencia y persistencia.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runMaintenance } from '../server/maintenance.ts';
import { setup, shop } from './helpers.ts';

test('base: cada dato duplicado devuelve su mensaje', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const a = (await app.register('+5491100000001', 'a@x.com')).data.token;
  app.advance(61_000);
  const repeated = await app.register('+5491100000002', 'a@x.com');
  assert.deepEqual([repeated.status, repeated.data.error], [409, 'Ese mail ya está registrado.']);
  const b = (await app.register('+5491100000004', 'b@x.com')).data.token;
  assert.equal((await app.call('POST', '/api/me/business', shop, a)).status, 201);
  const slug = await app.call('POST', '/api/me/business', shop, b);
  assert.deepEqual([slug.status, slug.data.error], [409, 'Ese enlace ya está en uso.']);
});

test('base: pedidos simultáneos no saltean límites', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const owner = (await app.register('+5491100000001', 'a@x.com')).data.token;
  const buyer = (await app.register('+5491100000002', 'b@x.com')).data.token;
  await app.call('POST', '/api/me/business', shop, owner);
  const create = (kind: string, i: number) => app.call('POST', '/api/me/items', { kind, name: `Cosa ${i}`, priceArs: 100 }, owner);
  const products = await Promise.all(Array.from({ length: 40 }, (_, i) => create('product', i)));
  assert.equal(products.filter((r) => r.status === 201).length, 30);
  const service = (await create('service', 1)).data.id;
  const startsAt = '2027-01-05T15:00:00-03:00';
  const bookings = await Promise.all(Array.from({ length: 6 }, () => app.call('POST', '/api/bookings', { itemId: service, startsAt }, buyer)));
  assert.deepEqual(bookings.map((r) => r.status).sort(), [201, 409, 409, 409, 409, 409]);
  const saved = (await app.call('GET', '/api/bookings', undefined, buyer)).data.bookings;
  assert.equal(saved[0].startsAt, '2027-01-05T18:00:00.000Z');
});

test('base: búsqueda literal y baja a Gratis', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const owner = (await app.register('+5491100000001', 'a@x.com')).data.token;
  const business = (await app.call('POST', '/api/me/business', shop, owner)).data.business;
  await app.store.setPlan(business.id, 'starter', new Date('2027-02-01T00:00:00Z'));
  for (let i = 0; i < 35; i++) await app.call('POST', '/api/me/items', { kind: 'product', name: `Café ${i}`, priceArs: 100 }, owner);
  const search = async (q: string) => (await app.call('GET', `/api/search?q=${encodeURIComponent(q)}&city=caba`, undefined, owner)).data.results.length;
  assert.equal(await search('CAFE'), 10); // un comercio ocupa como mucho 10 resultados
  assert.equal(await search('%%'), 0);
  assert.equal((await app.call('POST', '/api/me/plan/downgrade', { plan: 'free' }, owner)).status, 200);
  await runMaintenance(app.store, new Date('2027-01-03T12:00:00Z'));
  assert.equal((await app.store.listItems(business.id)).length, 30);
});

test('base: el comercio ve quién le escribió', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const owner = (await app.register('+5491100000001', 'a@x.com')).data.token;
  const buyer = (await app.register('+5491100000002', 'b@x.com')).data.token;
  await app.call('POST', '/api/me/business', shop, owner);
  const to = (await app.call('PUT', '/api/contacts/local', undefined, buyer)).data.id;
  await app.call('POST', '/api/messages', { to, text: 'Hola' }, buyer);
  const { conversations } = (await app.call('GET', '/api/conversations', undefined, owner)).data;
  assert.deepEqual(conversations.map((c: { phone: string }) => c.phone), ['+5491100000002']);
});

test('base: página del comercio con sus ítems y sin datos privados', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const owner = (await app.register('+5491100000001', 'a@x.com')).data.token;
  await app.call('POST', '/api/me/business', shop, owner);
  await app.call('POST', '/api/me/items', { kind: 'product', name: 'Yerba', priceArs: 100 }, owner);
  const page = await app.call('GET', '/api/businesses/local', undefined, owner);
  assert.equal(page.status, 200);
  assert.deepEqual(Object.keys(page.data.business).sort(), ['address', 'businessName', 'category', 'city', 'slug']);
  assert.deepEqual(page.data.items.map((i: { name: string }) => i.name), ['Yerba']);
  assert.equal((await app.call('GET', '/api/businesses/local')).status, 401);
  assert.equal((await app.call('GET', '/api/businesses/no-existe', undefined, owner)).status, 404);
});

test('base: panel del dueño de la app', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const owner = (await app.register('+5491100000001', 'a@x.com')).data.token;
  const admin = (await app.register('+5491100000003', 'c@x.com')).data.token;
  await app.call('POST', '/api/me/business', shop, owner);
  await app.call('POST', '/api/me/featured', { days: 7 }, owner);
  const adminId = (await app.call('GET', '/api/me', undefined, admin)).data.id;
  await app.call('POST', '/api/reports', { userId: adminId, reason: 'Spam' }, owner);

  for (const path of ['businesses', 'featured', 'reports']) {
    assert.equal((await app.call('GET', `/api/admin/${path}`, undefined, owner)).status, 403);
  }
  assert.equal((await app.call('GET', '/api/me', undefined, owner)).data.isAdmin, false);
  assert.equal((await app.call('GET', '/api/me', undefined, admin)).data.isAdmin, true);
  const [business] = (await app.call('GET', '/api/admin/businesses', undefined, admin)).data.businesses;
  assert.deepEqual([business.plan, business.phone, business.sellerLimit], ['free', '+5491100000001', 5]);
  const [featured] = (await app.call('GET', '/api/admin/featured', undefined, admin)).data.featured;
  assert.deepEqual([featured.businessName, featured.totalArs], ['Local', 2520]);
  const [report] = (await app.call('GET', '/api/admin/reports', undefined, admin)).data.reports;
  assert.deepEqual([report.reason, report.reporter.businessName, report.reported.phone], ['Spam', 'Local', '+5491100000003']);
});

test('límites: códigos SMS, ingresos fallidos y agenda', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const sms = (phone: string) => app.call('POST', '/api/auth/sms', { phone });
  for (let i = 0; i < 5; i++) { assert.equal((await sms('+5491100000001')).status, 202); app.advance(61_000); }
  assert.equal((await sms('+5491100000001')).status, 429);
  for (let i = 2; i <= 6; i++) assert.equal((await sms(`+549110000000${i}`)).status, 202);
  assert.equal((await sms('+5491100000007')).status, 429); // 10 desde la misma IP
  app.advance(3_600_000);
  assert.equal((await sms('+5491100000007')).status, 202);

  const login = (i: number) => app.call('POST', '/api/auth/login', { phone: `+54911200000${String(i).padStart(2, '0')}`, password: 'clave-erronea' });
  for (let i = 0; i < 30; i++) assert.equal((await login(i)).status, 401);
  assert.equal((await login(30)).status, 429);

  const token = (await app.register('+5491100000009', 'z@x.com')).data.token;
  const sync = () => app.call('POST', '/api/contacts/sync', { phones: [] }, token);
  for (let i = 0; i < 10; i++) assert.equal((await sync()).status, 200);
  assert.equal((await sync()).status, 429);
});
