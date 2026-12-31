import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, shop } from './helpers.ts';

test('registro, sesión, paso a comercio y cierre', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const created = await app.register('+5491100000000', 'a@b.com');
  assert.equal(created.status, 201);
  assert.equal(created.data.user.type, 'person');
  assert.equal('passwordHash' in created.data.user, false);
  const { token } = created.data;
  const upgraded = await app.call('POST', '/api/me/business', shop, token);
  assert.equal(upgraded.data.type, 'business');
  assert.equal((await app.call('POST', '/api/me/business', shop, token)).status, 409);
  await app.call('POST', '/api/auth/logout', {}, token);
  assert.equal((await app.call('GET', '/api/me', undefined, token)).status, 401);
});

test('no se repiten mail, número ni enlace', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const first = await app.register('+5491100000000', 'a@b.com');
  assert.equal((await app.register('+5491100000001', 'A@B.com')).status, 409);
  const sent = app.messages.length;
  app.advance(61_000);
  assert.equal((await app.call('POST', '/api/auth/sms', { phone: '+5491100000000' })).status, 202);
  assert.equal(app.messages.length, sent);
  const second = await app.register('+5491100000002', 'c@d.com');
  await app.call('POST', '/api/me/business', shop, first.data.token);
  assert.equal((await app.call('POST', '/api/me/business', shop, second.data.token)).status, 409);
});

test('recuperar contraseña cierra las sesiones anteriores', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const phone = '+5491100000000';
  const { data } = await app.register(phone, 'a@b.com');
  await app.call('POST', '/api/auth/sms', { phone, purpose: 'reset' });
  assert.equal((await app.call('POST', '/api/auth/reset', { phone, password: 'otra-clave-1', code: app.code() })).status, 200);
  assert.equal((await app.call('GET', '/api/me', undefined, data.token)).status, 401);
  assert.equal((await app.call('POST', '/api/auth/login', { phone, password: 'otra-clave-1' })).status, 200);
});

test('límites de SMS, código e ingreso', async (t) => {
  const app = await setup();
  t.after(() => app.server.close());
  const phone = '+5491100000000';
  await app.call('POST', '/api/auth/sms', { phone });
  assert.equal((await app.call('POST', '/api/auth/sms', { phone })).status, 429);
  const good = app.code();
  const bad = good === '000000' ? '111111' : '000000';
  const body = { phone, email: 'a@b.com', password: 'clave-segura' };
  for (let i = 0; i < 5; i++) await app.call('POST', '/api/auth/register', { ...body, code: bad });
  assert.equal((await app.call('POST', '/api/auth/register', { ...body, code: good })).status, 400);
  for (let i = 0; i < 5; i++) await app.call('POST', '/api/auth/login', { phone, password: 'incorrecta' });
  assert.equal((await app.call('POST', '/api/auth/login', { phone, password: 'incorrecta' })).status, 429);
});
