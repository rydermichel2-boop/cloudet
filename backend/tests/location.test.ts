import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distanceKm } from '../../shared/domain/geo.ts';
import { setup, shop } from './helpers.ts';

const OBELISCO = { latitude: -34.6037, longitude: -58.3816 };
const LA_PLATA = { latitude: -34.9214, longitude: -57.9545 };
const CORDOBA = { latitude: -31.4167, longitude: -64.1833 };

test('distancia entre el Obelisco y La Plata', () => {
  assert.equal(Math.round(distanceKm(OBELISCO, LA_PLATA)), 53);
});

test('mapa: ubicaciones, orden por cercanía y sucursales Premium', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const admin = (await app.register('+5491100000003', 'admin@x.com')).data.token;
  const owners: string[] = [];
  for (const [i, slug] of ['lejos', 'cerca', 'sin-mapa'].entries()) {
    const token = (await app.register(`+549110000001${i}`, `${slug}@x.com`)).data.token;
    await app.call('POST', '/api/me/business', { ...shop, businessName: slug, slug }, token);
    await app.call('POST', '/api/me/items', { kind: 'product', name: 'Yerba', priceArs: 100 }, token);
    owners.push(token);
  }
  const [far, near] = owners;
  const put = (token: string, body: object, path = '/api/me/location') => app.call('PUT', path, body, token);

  assert.equal((await put(far, { latitude: 91, longitude: 0 })).status, 400);
  assert.equal((await put(far, { latitude: '1', longitude: 2 })).status, 400);
  assert.equal((await put(far, { latitude: 1, longitude: null })).status, 400);
  assert.equal((await put(admin, OBELISCO)).status, 403); // no tiene comercio
  assert.equal((await put(far, CORDOBA)).status, 200);
  assert.equal((await put(near, LA_PLATA)).status, 200);
  assert.deepEqual((await app.call('GET', '/api/me', undefined, near)).data.business.latitude, LA_PLATA.latitude);

  const search = async (query = '') => (await app.call('GET', `/api/search?q=yerba${query}`, undefined, admin)).data.results;
  const here = `&lat=${OBELISCO.latitude}&lng=${OBELISCO.longitude}`;
  const names = (list: any[]) => list.map((r) => r.business.businessName);
  const ordered = await search(here);
  assert.deepEqual(names(ordered), ['cerca', 'lejos', 'sin-mapa']);
  assert.deepEqual(ordered.map((r: any) => r.distanceKm && Math.round(r.distanceKm)), [53, 647, null]);
  assert.deepEqual(ordered.map((r: any) => r.places.length), [1, 1, 0]);
  assert.equal((await search()).every((r: any) => r.distanceKm === null), true);
  for (const bad of ['&lat=1', '&lat=&lng=', '&lat=abc&lng=1', '&lat=100&lng=1']) {
    assert.equal((await app.call('GET', `/api/search?q=yerba${bad}`, undefined, admin)).status, 400, bad);
  }

  // Con Premium, una sucursal cercana cuenta; al vencer el plan deja de mostrarse.
  await app.call('PATCH', '/api/admin/plans/lejos', { plan: 'premium', paidUntil: '2027-02-01T00:00:00Z' }, admin);
  const branch = (await app.call('POST', '/api/me/branches', { name: 'Centro', address: 'Calle 2', city: 'CABA' }, far)).data;
  assert.equal((await put(near, OBELISCO, `/api/me/branches/${branch.id}`)).status, 404);
  assert.equal((await put(far, OBELISCO, `/api/me/branches/${branch.id}`)).status, 200);
  const premium = await search(here);
  assert.deepEqual(names(premium), ['lejos', 'cerca', 'sin-mapa']);
  assert.deepEqual(premium[0].places.map((p: any) => p.name), [null, 'Centro']);
  app.advance(40 * 24 * 3_600_000);
  assert.deepEqual(names(await search(here)), ['cerca', 'lejos', 'sin-mapa']);

  await put(near, { latitude: null, longitude: null });
  assert.deepEqual((await search(here)).find((r: any) => r.business.slug === 'cerca').places, []);
});
