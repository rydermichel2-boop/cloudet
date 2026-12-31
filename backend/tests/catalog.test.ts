import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, shop } from './helpers.ts';

const item = { kind: 'product', name: 'Café molido', priceArs: 5000 };

async function business(app: Awaited<ReturnType<typeof setup>>, phone: string, slug: string) {
  const { data } = await app.register(phone, `${slug}@b.com`);
  await app.call('POST', '/api/me/business', { ...shop, slug }, data.token);
  return data.token as string;
}

test('solo comercios cargan, y nadie toca lo ajeno', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const person = (await app.register('+5491100000009', 'p@b.com')).data.token;
  assert.equal((await app.call('POST', '/api/me/items', item, person)).status, 403);
  const owner = await business(app, '+5491100000001', 'uno');
  const other = await business(app, '+5491100000002', 'dos');
  const { data } = await app.call('POST', '/api/me/items', { ...item, businessId: 'otro' }, owner);
  assert.notEqual(data.businessId, 'otro');
  assert.equal((await app.call('PUT', `/api/me/items/${data.id}`, item, other)).status, 404);
  assert.equal((await app.call('DELETE', `/api/me/items/${data.id}`, undefined, other)).status, 404);
  assert.equal((await app.call('PUT', `/api/me/items/${data.id}`, { ...item, priceArs: 6000 }, owner)).data.priceArs, 6000);
  assert.equal((await app.call('DELETE', `/api/me/items/${data.id}`, undefined, owner)).status, 200);
  assert.equal((await app.call('POST', '/api/me/items', { ...item, priceArs: -1 }, owner)).status, 400);
});

test('Gratis admite 30 y borrar libera lugar', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const token = await business(app, '+5491100000001', 'uno');
  const created = await Promise.all(Array.from({ length: 31 }, () => app.call('POST', '/api/me/items', item, token)));
  assert.equal(created.filter((r) => r.status === 201).length, 30);
  assert.equal(created.filter((r) => r.status === 403).length, 1);
  const list = (await app.call('GET', '/api/me/items', undefined, token)).data;
  assert.deepEqual([list.products, list.plan], [{ used: 30, max: 30 }, 'free']);
  const service = await app.call('POST', '/api/me/items', { ...item, kind: 'service' }, token);
  assert.equal(service.status, 201);
  assert.equal((await app.call('PUT', `/api/me/items/${service.data.id}`, item, token)).status, 400);
  await app.call('DELETE', `/api/me/items/${list.items[0].id}`, undefined, token);
  assert.equal((await app.call('POST', '/api/me/items', item, token)).status, 201);
});

test('buscar ignora tildes y no expone datos del dueño', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const token = await business(app, '+5491100000001', 'uno');
  await app.call('POST', '/api/me/items', item, token);
  const found = (await app.call('GET', '/api/search?q=CAFE&city=caba', undefined, token)).data.results;
  assert.equal(found.length, 1);
  assert.deepEqual(Object.keys(found[0].business).sort(), ['address', 'businessName', 'city', 'slug']);
  assert.equal((await app.call('GET', '/api/search?q=cafe&city=rosario', undefined, token)).data.results.length, 0);
  assert.equal((await app.call('GET', '/api/search?q=', undefined, token)).status, 400);
  assert.equal((await app.call('GET', '/api/search?q=cafe')).status, 401);
});
