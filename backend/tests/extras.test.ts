import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runMaintenance } from '../server/maintenance.ts';
import { setup, shop } from './helpers.ts';

// Reloj inicial: 2027-01-01 12:00 UTC. El número terminado en 3 es el del dueño de la app.
async function world() {
  const app = await setup();
  const account = async (n: number) => {
    const { data } = await app.register(`+549110000000${n}`, `${n}@b.com`);
    return { token: data.token as string, id: data.user.id as string };
  };
  const owner = await account(1);
  const buyer = await account(2);
  const admin = await account(3);
  await app.call('POST', '/api/me/business', shop, owner.token);
  const add = async (kind: string, name = 'Algo') =>
    (await app.call('POST', '/api/me/items', { kind, name, priceArs: 1000 }, owner.token)).data.id as string;
  const premium = () => app.call('PATCH', `/api/admin/plans/${shop.slug}`, { plan: 'premium', paidUntil: '2027-03-01T00:00:00Z' }, admin.token);
  return { app, owner, buyer, admin, add, premium };
}

test('cupón: descuento del servidor y un solo uso', async (t) => {
  const { app, owner, buyer, add } = await world();
  t.after(() => app.server.close());
  const product = await add('product');
  const other = await add('product');
  const coupon = (await app.call('POST', '/api/me/coupons', { percent: 20, itemIds: [product], expiresAt: '2027-02-01T00:00:00Z' }, owner.token)).data;
  const order = (items: string[]) => app.call('POST', '/api/orders', { items: items.map((itemId) => ({ itemId, quantity: 1 })), couponCode: coupon.code }, buyer.token);
  assert.equal((await order([other])).status, 400);
  const first = await order([product, other]);
  assert.deepEqual([first.data.discountArs, first.data.totalArs], [200, 1800]);
  assert.equal((await order([product])).status, 409);
});

test('destacado: se paga, se activa y va primero', async (t) => {
  const { app, owner, buyer, admin, add } = await world();
  t.after(() => app.server.close());
  await add('product', 'Pan común');
  const second = await add('product', 'Pan integral');
  const { data } = await app.call('POST', '/api/me/featured', { itemId: second, days: 7 }, owner.token);
  assert.deepEqual([data.totalArs, data.status], [2520, 'pending']);
  const path = `/api/admin/featured/${data.id}`;
  assert.equal((await app.call('PATCH', path, { status: 'active' }, owner.token)).status, 403);
  assert.equal((await app.call('PATCH', path, { status: 'active' }, admin.token)).status, 200);
  const results = (await app.call('GET', '/api/search?q=pan', undefined, buyer.token)).data.results;
  assert.deepEqual([results[0].id, results[0].featured], [second, true]);
  app.advance(8 * 86_400_000);
  assert.equal((await app.call('GET', '/api/me/featured', undefined, owner.token)).data.featured[0].status, 'expired');
});

test('chat: permisos, cifrado, fotos, contactos y bloqueo', async (t) => {
  const { app, owner, buyer, admin } = await world();
  t.after(() => app.server.close());
  const send = (from: string, to: string, extra: object) => app.call('POST', '/api/messages', { to, ...extra }, from);
  assert.equal((await send(owner.token, buyer.id, { text: 'hola' })).status, 403);
  assert.equal((await send(buyer.token, owner.id, { text: 'hola' })).status, 201);
  app.advance(1000);
  assert.equal((await send(owner.token, buyer.id, { text: 'buenas' })).status, 201);
  const stored = await app.store.table('message').list();
  assert.equal(Buffer.from(stored[0].payload, 'base64').includes(Buffer.from('hola')), false);
  const thread = await app.call('GET', `/api/messages?with=${owner.id}`, undefined, buyer.token);
  assert.deepEqual(thread.data.messages.map((m: any) => m.text), ['hola', 'buenas']);
  assert.equal((await app.call('GET', `/api/messages?with=${owner.id}`, undefined, admin.token)).data.messages.length, 0);
  const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
  assert.equal((await send(buyer.token, owner.id, { image: png, mime: 'image/png' })).status, 201);
  assert.equal((await send(buyer.token, owner.id, { image: png, mime: 'image/jpeg' })).status, 400);

  assert.equal((await app.call('POST', '/api/contacts/sync', { phones: ['+5491100000001', '123'] }, buyer.token)).data.added, 1);
  assert.equal((await app.call('GET', '/api/contacts', undefined, buyer.token)).data.contacts.length, 1);
  await app.call('PUT', `/api/blocks/${buyer.id}`, {}, owner.token);
  assert.equal((await send(buyer.token, owner.id, { text: 'hola' })).status, 403);
  assert.equal((await app.call('GET', '/api/contacts', undefined, buyer.token)).data.contacts.length, 0);
  assert.equal((await app.call('POST', '/api/reports', { userId: owner.id, reason: 'Molesta' }, buyer.token)).status, 201);
  assert.equal((await app.call('GET', '/api/admin/reports', undefined, buyer.token)).status, 403);
  assert.equal((await app.call('GET', '/api/admin/reports', undefined, admin.token)).data.reports.length, 1);
});

test('sucursales, vendedores por sucursal y calendario', async (t) => {
  const { app, owner, buyer, admin, add, premium } = await world();
  t.after(() => app.server.close());
  const branch = () => app.call('POST', '/api/me/branches', { name: 'Centro', address: 'Calle 2', city: 'CABA' }, owner.token);
  assert.equal((await branch()).status, 403);
  await premium();
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push((await branch()).data.id);
  assert.equal((await branch()).status, 403);
  const staff = (branchId?: string) => app.call('POST', '/api/me/staff', { name: 'V', branchId }, owner.token);
  for (let i = 0; i < 5; i++) await staff();
  assert.equal((await staff()).status, 403);
  assert.equal((await staff(ids[0])).status, 201);
  assert.equal((await app.call('DELETE', `/api/me/branches/${ids[0]}`, undefined, owner.token)).status, 409);

  const service = await add('service');
  const booking = (await app.call('POST', '/api/bookings', { itemId: service, startsAt: '2027-01-10T10:00:00Z' }, buyer.token)).data.id;
  const ics = await app.call('GET', `/api/bookings/${booking}/calendar.ics`, undefined, buyer.token);
  assert.match(ics.data, /DTSTART:20270110T100000Z/);
  assert.equal((await app.call('GET', `/api/bookings/${booking}/calendar.ics`, undefined, admin.token)).status, 404);
});

test('baja a Gratis: respaldo 24 h, después se recorta y se avisa', async (t) => {
  const { app, owner, buyer, add, premium } = await world();
  t.after(() => app.server.close());
  await premium();
  for (let i = 0; i < 35; i++) await add('product');
  const service = await add('service');
  const others = await app.customers(7);
  let made = 0;
  const book = (startsAt: string) => app.call('POST', '/api/bookings', { itemId: service, startsAt }, others[made++ % 7].token);
  for (let i = 10; i < 27; i++) await book(`2027-02-${i}T10:00:00Z`);
  for (let i = 10; i < 27; i++) await book(`2027-01-${i}T10:00:00Z`);
  assert.equal((await app.call('POST', '/api/me/plan/downgrade', { plan: 'free' }, owner.token)).status, 200);
  const items = async () => (await app.call('GET', '/api/me/items', undefined, owner.token)).data;

  await runMaintenance(app.store, new Date('2027-01-02T11:00:00Z'));
  assert.equal((await items()).products.used, 35);
  assert.match((await app.call('GET', '/api/me/products.csv', undefined, owner.token)).data, /^nombre,precio_ars/);

  await runMaintenance(app.store, new Date('2027-01-02T13:00:00Z'));
  const after = await items();
  assert.deepEqual([after.products.used, after.services.used], [30, 1]);
  const bookings = (await app.call('GET', '/api/me/bookings', undefined, owner.token)).data.bookings;
  const scheduled = (month: string) => bookings.filter((b: any) => b.status === 'scheduled' && b.startsAt.startsWith(month)).length;
  assert.deepEqual([scheduled('2027-01'), scheduled('2027-02')], [17, 15]);
  // Se recortan 2 turnos al azar: se cuentan los avisos de todos los clientes.
  let notices = 0;
  for (const { token } of others) notices += (await app.call('GET', '/api/notifications', undefined, token)).data.notifications.length;
  assert.equal(notices, 2);
});

test('plan vencido pasa a Gratis después de la gracia', async (t) => {
  const { app, owner, premium } = await world();
  t.after(() => app.server.close());
  await premium();
  const plan = async () => (await app.call('GET', '/api/me/plan', undefined, owner.token)).data.plan;
  await runMaintenance(app.store, new Date('2027-03-05T00:00:00Z'));
  assert.equal(await plan(), 'premium');
  await runMaintenance(app.store, new Date('2027-03-09T00:00:00Z'));
  app.advance(70 * 86_400_000);
  assert.equal(await plan(), 'free');
});
