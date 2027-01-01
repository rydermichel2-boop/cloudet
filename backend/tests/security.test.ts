import { test } from 'node:test';
import assert from 'node:assert/strict';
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

test('ingreso: probar muchas contraseñas a la vez no esquiva el bloqueo', async (t) => {
  const { app } = await world();
  t.after(() => app.server.close());
  const login = (password: string) => app.call('POST', '/api/auth/login', { phone: '+54 11 0000 0001', password });
  const results = await Promise.all(Array.from({ length: 40 }, () => login('incorrecta')));
  assert.equal(results.filter((r) => r.status === 401).length, 5);
  assert.equal(results.filter((r) => r.status === 429).length, 35);
  assert.equal((await login('clave-segura')).status, 429);
  app.advance(15 * 60_000 + 1);
  assert.equal((await login('clave-segura')).status, 200);
});

test('chat: la foto se pide aparte y solo la ven los dos', async (t) => {
  const { app, owner, buyer, admin } = await world();
  t.after(() => app.server.close());
  const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
  const send = (extra: object) => app.call('POST', '/api/messages', { to: owner.id, ...extra }, buyer.token);
  for (const mime of ['toString', 'constructor', '__proto__']) assert.equal((await send({ image: png, mime })).status, 400, mime);
  const { data } = await send({ image: png, mime: 'image/png' });
  const thread = (await app.call('GET', `/api/messages?with=${owner.id}`, undefined, buyer.token)).data.messages;
  assert.deepEqual([thread[0].kind, thread[0].mime, 'image' in thread[0]], ['image', 'image/png', false]);
  const photo = (token?: string) => app.call('GET', `/api/messages/${data.id}/image`, undefined, token);
  assert.equal((await photo(owner.token)).data.image, png);
  assert.equal((await photo(buyer.token)).data.image, png);
  assert.equal((await photo(admin.token)).status, 404);
  assert.equal((await photo()).status, 401);
});

test('chat: tope de mensajes por minuto y el hilo trae los últimos 100', async (t) => {
  const { app, owner, buyer } = await world();
  t.after(() => app.server.close());
  const send = (text: string) => app.call('POST', '/api/messages', { to: owner.id, text }, buyer.token);
  for (let i = 0; i < 60; i++) await send(`a${i}`);
  assert.equal((await send('de más')).status, 429);
  app.advance(60_001);
  for (let i = 0; i < 45; i++) await send(`b${i}`);
  const thread = (await app.call('GET', `/api/messages?with=${owner.id}`, undefined, buyer.token)).data.messages;
  assert.equal(thread.length, 100);
  assert.equal((await app.call('GET', '/api/conversations', undefined, owner.token)).data.conversations.length, 1);
});

test('sucursales: pedidos simultáneos no pasan el límite', async (t) => {
  const { app, owner, premium } = await world();
  t.after(() => app.server.close());
  await premium();
  const results = await Promise.all(Array.from({ length: 12 }, () =>
    app.call('POST', '/api/me/branches', { name: 'Centro', address: 'Calle 2', city: 'CABA' }, owner.token)));
  assert.equal(results.filter((r) => r.status === 201).length, 4);
});

test('turnos: un cliente no acapara la agenda y lo que ya pasó no se cancela', async (t) => {
  const { app, owner, buyer, add } = await world();
  t.after(() => app.server.close());
  const service = await add('service');
  const book = (hour: number) => app.call('POST', '/api/bookings', { itemId: service, startsAt: `2027-01-02T${hour}:00:00Z` }, buyer.token);
  const results = await Promise.all(Array.from({ length: 9 }, (_, i) => book(10 + i)));
  assert.equal(results.filter((r) => r.status === 201).length, 5);
  const booked = results.find((r) => r.status === 201)!.data.id;
  app.advance(3 * 86_400_000);
  const path = `/api/bookings/${booked}`;
  assert.equal((await app.call('POST', `${path}/status`, { status: 'cancelled' }, owner.token)).status, 409);
  assert.equal((await app.call('PUT', path, { startsAt: '2027-01-20T10:00:00Z' }, owner.token)).status, 409);
  assert.equal((await app.call('POST', `${path}/status`, { status: 'done' }, owner.token)).status, 200);
  // Los que ya pasaron no cuentan para el tope.
  assert.equal((await app.call('POST', '/api/bookings', { itemId: service, startsAt: '2027-01-20T10:00:00Z' }, buyer.token)).status, 201);
});

test('búsqueda: un comercio no tapa a otro ni a los destacados', async (t) => {
  const { app, owner, buyer, admin, add } = await world();
  t.after(() => app.server.close());
  const paid = await add('product', 'Pan destacado');
  const { data } = await app.call('POST', '/api/me/featured', { itemId: paid, days: 7 }, owner.token);
  await app.call('PATCH', `/api/admin/featured/${data.id}`, { status: 'active' }, admin.token);
  await app.call('POST', '/api/me/business', { ...shop, slug: 'otro', businessName: 'Otro' }, buyer.token);
  await app.call('POST', '/api/me/items', { kind: 'product', name: 'Pan del otro', priceArs: 100 }, buyer.token);
  for (let i = 0; i < 29; i++) await add('product', `Pan ${i}`);
  const results = (await app.call('GET', '/api/search?q=pan', undefined, admin.token)).data.results;
  assert.deepEqual([results[0].id, results[0].featured], [paid, true]);
  assert.equal(results.length, 12); // el destacado, 10 más nuevos del mismo comercio y el del otro
  assert.ok(results.some((r: any) => r.name === 'Pan del otro'));
});

test('tope general de pedidos por cuenta', async (t) => {
  const { app, buyer } = await world();
  t.after(() => app.server.close());
  const me = () => app.call('GET', '/api/me', undefined, buyer.token);
  for (let i = 0; i < 300; i++) await me();
  assert.equal((await me()).status, 429);
  app.advance(60_001);
  assert.equal((await me()).status, 200);
});
