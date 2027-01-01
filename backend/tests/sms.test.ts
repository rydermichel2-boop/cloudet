import assert from 'node:assert/strict';
import test from 'node:test';
import { smsFromEnv, twilioSms } from '../server/sms.ts';
import { setup } from './helpers.ts';

const config = { accountSid: 'AC123', user: 'SK1', password: 'secreto', from: '+15005550006' };
const env = { SMS_MODE: 'twilio', TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: 'token', TWILIO_FROM: '+15005550006' };

test('Twilio recibe el pedido con su formato', async () => {
  const calls: [string, RequestInit][] = [];
  const fake = (async (url: string, init: RequestInit) => { calls.push([url, init]); return new Response('{}', { status: 201 }); }) as typeof fetch;
  await twilioSms(config, fake)('+5491100000001', 'Hola');
  const [url, init] = calls[0];
  assert.equal(url, 'https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
  assert.equal((init.headers as Record<string, string>).authorization, `Basic ${Buffer.from('SK1:secreto').toString('base64')}`);
  assert.deepEqual(Object.fromEntries(init.body as URLSearchParams), { To: '+5491100000001', Body: 'Hola', ValidityPeriod: '600', From: '+15005550006' });

  await twilioSms({ ...config, messagingServiceSid: 'MG1' }, fake)('+5491100000001', 'Hola');
  const body = calls[1][1].body as URLSearchParams;
  assert.equal(body.get('MessagingServiceSid'), 'MG1');
  assert.equal(body.has('From'), false);
});

test('los errores de Twilio no incluyen el número ni las claves', async () => {
  const rejects = (async () => new Response(JSON.stringify({ code: 21614, message: "'To' +5491100000001 is not a mobile" }), { status: 400 })) as typeof fetch;
  await assert.rejects(twilioSms(config, rejects)('+5491100000001', 'Hola'), (error: Error) => {
    assert.match(error.message, /HTTP 400, código 21614/);
    assert.doesNotMatch(error.message, /5491100000001|secreto/);
    return true;
  });
  const offline = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
  await assert.rejects(twilioSms(config, offline)('+5491100000001', 'Hola'), /No se pudo conectar/);
});

test('la configuración incompleta no deja arrancar', () => {
  assert.throws(() => smsFromEnv({}), /SMS_MODE/);
  assert.throws(() => smsFromEnv({ SMS_MODE: 'console', NODE_ENV: 'production' }), /producción/);
  assert.throws(() => smsFromEnv({ ...env, TWILIO_ACCOUNT_SID: '' }), /TWILIO_ACCOUNT_SID/);
  assert.throws(() => smsFromEnv({ ...env, TWILIO_ACCOUNT_SID: 'SK123' }), /AC/);
  assert.throws(() => smsFromEnv({ ...env, TWILIO_AUTH_TOKEN: '' }), /TWILIO_AUTH_TOKEN/);
  assert.throws(() => smsFromEnv({ ...env, TWILIO_API_KEY_SID: 'SK1' }), /TWILIO_API_KEY_SECRET/);
  assert.throws(() => smsFromEnv({ ...env, TWILIO_FROM: '' }), /TWILIO_FROM/);
  assert.throws(() => smsFromEnv({ ...env, SMS_COUNTRY_CODES: '54' }), /SMS_COUNTRY_CODES/);
  assert.deepEqual(smsFromEnv({ ...env, NODE_ENV: 'production' }).countries, ['+54']);
  assert.deepEqual(smsFromEnv({ ...env, SMS_COUNTRY_CODES: '+54, +598' }).countries, ['+54', '+598']);
});

test('solo se envían códigos a los países habilitados', async (t) => {
  const { call, messages, server } = await setup({ smsCountries: ['+54'] });
  t.after(() => server.close());
  const other = await call('POST', '/api/auth/sms', { phone: '+14155550100' });
  assert.equal(other.status, 400);
  assert.equal(messages.length, 0);
  assert.equal((await call('POST', '/api/auth/sms', { phone: '+5491100000001' })).status, 202);
  assert.equal(messages.length, 1);
});

test('si el envío falla, la respuesta no revela si el número tiene cuenta', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const sent: string[] = [];
  let failing = false;
  const { call, advance, server } = await setup({
    sendSms: async (_phone, message) => {
      if (failing) throw new Error('Twilio no anda');
      sent.push(message);
    },
  });
  t.after(() => server.close());
  const phone = '+5491100000001';
  await call('POST', '/api/auth/sms', { phone });
  const code = sent[0].match(/\d{6}/)![0];
  await call('POST', '/api/auth/register', { phone, email: 'a@x.com', password: 'clave-segura', code });
  failing = true;
  advance(61_000);
  const known = await call('POST', '/api/auth/sms', { phone, purpose: 'reset' });
  const unknown = await call('POST', '/api/auth/sms', { phone: '+5491100000009', purpose: 'reset' });
  assert.deepEqual(known, unknown);
  assert.equal(known.status, 202);
  assert.equal(logged.mock.callCount(), 1);
});
