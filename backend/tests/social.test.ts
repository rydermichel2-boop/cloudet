import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, shop } from './helpers.ts';

test('reseñas solo de clientes atendidos, y favoritos', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const owner = (await app.register('+5491100000001', 'a@b.com')).data.token;
  const buyer = (await app.register('+5491100000002', 'c@d.com')).data.token;
  await app.call('POST', '/api/me/business', shop, owner);
  const item = (await app.call('POST', '/api/me/items', { kind: 'product', name: 'Algo', priceArs: 100 }, owner)).data.id;
  const path = `/api/businesses/${shop.slug}/review`;
  const rate = (rating: number) => app.call('PUT', path, { rating, comment: 'Bien' }, buyer);

  assert.equal((await rate(5)).status, 403);
  const order = (await app.call('POST', '/api/orders', { items: [{ itemId: item, quantity: 1 }] }, buyer)).data.id;
  assert.equal((await rate(5)).status, 403);
  for (const status of ['in_process', 'delivered']) await app.call('POST', `/api/orders/${order}/status`, { status }, owner);
  assert.equal((await rate(6)).status, 400);
  assert.equal((await rate(5)).status, 200);
  assert.equal((await rate(4)).status, 200);
  const list = (await app.call('GET', `${path}s`, undefined, buyer)).data;
  assert.deepEqual([list.count, list.average, list.reviews[0].mine], [1, 4, true]);
  assert.equal('customerId' in list.reviews[0], false);
  assert.equal((await app.call('DELETE', path, undefined, owner)).status, 404);
  assert.equal((await app.call('DELETE', path, undefined, buyer)).status, 200);

  const favorite = `/api/favorites/${shop.slug}`;
  await app.call('PUT', favorite, {}, buyer);
  await app.call('PUT', favorite, {}, buyer);
  assert.equal((await app.call('GET', '/api/favorites', undefined, buyer)).data.favorites.length, 1);
  assert.equal((await app.call('GET', '/api/favorites', undefined, owner)).data.favorites.length, 0);
  await app.call('DELETE', favorite, undefined, buyer);
  assert.equal((await app.call('GET', '/api/favorites', undefined, buyer)).data.favorites.length, 0);
});
