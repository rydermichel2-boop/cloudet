import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, shop } from './helpers.ts';

// El reloj de las pruebas arranca el 2027-01-01 a las 12:00 UTC.
async function world() {
  const app = await setup();
  const account = async (n: number) => (await app.register(`+549110000000${n}`, `${n}@b.com`)).data.token as string;
  const owner = await account(1);
  const buyer = await account(2);
  const stranger = await account(3);
  await app.call('POST', '/api/me/business', shop, owner);
  const add = async (kind: string) =>
    (await app.call('POST', '/api/me/items', { kind, name: 'Algo', priceArs: 100 }, owner)).data.id as string;
  return { app, owner, buyer, stranger, product: await add('product'), service: await add('service') };
}

test('pedido: total del servidor, estados y permisos', async (t) => {
  const { app, owner, buyer, stranger, product, service } = await world();
  t.after(() => app.server.close());
  const items = [{ itemId: product, quantity: 3 }];
  const { data: order } = await app.call('POST', '/api/orders', { items, totalArs: 1 }, buyer);
  assert.equal(order.totalArs, 300);
  assert.equal((await app.call('POST', '/api/orders', { items }, owner)).status, 400);
  assert.equal((await app.call('POST', '/api/orders', { items: [{ itemId: service, quantity: 1 }] }, buyer)).status, 404);
  const move = (token: string, status: string) => app.call('POST', `/api/orders/${order.id}/status`, { status }, token);
  assert.equal((await move(stranger, 'cancelled')).status, 404);
  assert.equal((await move(buyer, 'delivered')).status, 409);
  assert.equal((await move(owner, 'in_process')).status, 200);
  assert.equal((await move(buyer, 'cancelled')).status, 409);
  assert.equal((await move(owner, 'delivered')).status, 200);
  assert.equal((await app.call('GET', '/api/me/orders', undefined, owner)).data.orders[0].customerPhone, '+5491100000002');
  assert.equal((await app.call('GET', '/api/orders', undefined, stranger)).data.orders.length, 0);
});

test('turno: regla de las 3 horas', async (t) => {
  const { app, owner, buyer, stranger, service } = await world();
  t.after(() => app.server.close());
  const book = (startsAt: string) => app.call('POST', '/api/bookings', { itemId: service, startsAt }, buyer);
  assert.equal((await book('2026-12-30T10:00:00Z')).status, 400);
  assert.equal((await book('2027-01-02T10:00')).status, 400);
  const { data } = await book('2027-01-01T14:00:00Z'); // faltan 2 horas
  const path = `/api/bookings/${data.id}`;
  assert.equal((await app.call('PUT', path, { startsAt: '2027-01-05T10:00:00Z' }, buyer)).status, 409);
  assert.equal((await app.call('POST', `${path}/status`, { status: 'cancelled' }, buyer)).status, 409);
  assert.equal((await app.call('POST', `${path}/status`, { status: 'done' }, buyer)).status, 409);
  assert.equal((await app.call('POST', `${path}/status`, { status: 'cancelled' }, stranger)).status, 404);
  assert.equal((await app.call('PUT', path, { startsAt: '2027-01-05T10:00:00Z' }, owner)).status, 200);
  assert.equal((await app.call('POST', `${path}/status`, { status: 'cancelled' }, buyer)).status, 200);
});

test('turno: 15 por mes en Gratis', async (t) => {
  const { app, owner, buyer, service } = await world();
  t.after(() => app.server.close());
  const book = (startsAt: string, token = buyer) => app.call('POST', '/api/bookings', { itemId: service, startsAt }, token);
  const others = await app.customers(4);
  const results = await Promise.all(Array.from({ length: 16 }, (_, i) => book(`2027-01-10T10:${String(i).padStart(2, '0')}:00Z`, others[i % 4].token)));
  assert.equal(results.filter((r) => r.status === 201).length, 15);
  // 1 de febrero 02:00 UTC todavía es enero en Argentina.
  assert.equal((await book('2027-02-01T02:00:00Z')).status, 409);
  const february = await book('2027-02-02T10:00:00Z');
  assert.equal(february.status, 201);
  assert.equal((await app.call('PUT', `/api/bookings/${february.data.id}`, { startsAt: '2027-01-11T10:00:00Z' }, buyer)).status, 409);
  const first = results.find((r) => r.status === 201)!.data.id;
  await app.call('POST', `/api/bookings/${first}/status`, { status: 'cancelled' }, owner);
  assert.equal((await book('2027-01-12T10:00:00Z')).status, 201);
});

test('turno: no se repite el horario en un comercio', async (t) => {
  const { app, buyer, stranger, service } = await world();
  t.after(() => app.server.close());
  const book = (token: string, startsAt: string) => app.call('POST', '/api/bookings', { itemId: service, startsAt }, token);
  const both = await Promise.all([book(buyer, '2027-01-10T10:00:00Z'), book(stranger, '2027-01-10T07:00:00-03:00')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  const other = await book(buyer, '2027-01-10T11:00:00Z');
  const move = () => app.call('PUT', `/api/bookings/${other.data.id}`, { startsAt: '2027-01-10T10:00:00Z' }, buyer);
  assert.equal((await move()).status, 409);
  const index = both.findIndex((r) => r.status === 201);
  await app.call('POST', `/api/bookings/${both[index].data.id}/status`, { status: 'cancelled' }, [buyer, stranger][index]);
  assert.equal((await move()).status, 200);
});

test('turno: en Premium cada empleado atiende a la misma hora', async (t) => {
  const { app, owner, buyer, stranger, service } = await world();
  t.after(() => app.server.close());
  assert.equal((await app.call('POST', '/api/me/staff', { name: 'Ana' }, owner)).status, 403);
  const shopId = (await app.call('GET', '/api/me', undefined, owner)).data.business.id;
  await app.store.setPlan(shopId, 'premium', new Date('2027-02-01T00:00:00Z'));
  const ana = (await app.call('POST', '/api/me/staff', { name: 'Ana' }, owner)).data.id;
  const beto = (await app.call('POST', '/api/me/staff', { name: 'Beto' }, owner)).data.id;
  const startsAt = '2027-01-10T10:00:00Z';
  const book = (token: string, extra: object = {}) => app.call('POST', '/api/bookings', { itemId: service, startsAt, ...extra }, token);
  const first = await book(buyer, { staffId: beto });
  assert.equal(first.data.staffName, 'Beto');
  assert.equal((await book(stranger, { staffId: beto })).status, 409);
  assert.equal((await book(stranger)).data.staffId, ana);
  assert.equal((await book(stranger)).status, 409);
  assert.equal((await book(stranger, { staffId: 'nadie' })).status, 400);
  assert.equal((await app.call('DELETE', `/api/me/staff/${ana}`, undefined, owner)).status, 409);
  const list = await app.call('GET', `/api/staff?itemId=${service}`, undefined, buyer);
  assert.equal(list.data.staff.length, 2);
});

test('vendedores: tope de 5 que solo el dueño de la app amplía', async (t) => {
  // En las pruebas, `stranger` usa el número del dueño de la app.
  const { app, owner, buyer, stranger: admin } = await world();
  t.after(() => app.server.close());
  const shopId = (await app.call('GET', '/api/me', undefined, owner)).data.business.id;
  await app.store.setPlan(shopId, 'premium', new Date('2027-02-01T00:00:00Z'));
  const add = () => app.call('POST', '/api/me/staff', { name: 'Vendedor' }, owner);
  const first = await Promise.all(Array.from({ length: 6 }, add));
  assert.deepEqual(first.map((r) => r.status).sort(), [201, 201, 201, 201, 201, 403]);
  const patch = (token: string, sellerLimit: number) =>
    app.call('PATCH', `/api/admin/businesses/${shop.slug}`, { sellerLimit }, token);
  assert.equal((await patch(owner, 8)).status, 403);
  assert.equal((await patch(buyer, 8)).status, 403);
  assert.equal((await patch(admin, 4)).status, 400);
  assert.equal((await patch(admin, 6)).status, 200);
  assert.equal((await add()).status, 201);
  assert.equal((await add()).status, 403);
});
