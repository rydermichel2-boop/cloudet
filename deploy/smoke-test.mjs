// Prueba de humo del despliegue ya levantado, en modo de prueba (SMS simulado).
// Crea cuentas de mentira: usala solo en una instalación descartable, nunca en la de verdad.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8080';
const logs = () => execSync(process.env.LOGS_CMD ?? 'docker compose logs api', { encoding: 'utf8' });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function call(method, path, body, token) {
  const response = await fetch(base + path, {
    method, body: body && JSON.stringify(body), headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  const text = await response.text();
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${text}`);
  return { response, data: response.headers.get('content-type')?.startsWith('application/json') ? JSON.parse(text) : text };
}

for (let attempt = 1; ; attempt++) {
  try { await call('GET', '/api/health'); break; } catch (error) {
    if (attempt === 60) throw error;
    await pause(2000);
  }
}

const page = await call('GET', '/');
assert.match(page.data, /<div id="root">/);
assert.ok(page.response.headers.get('content-security-policy'), 'falta la Content-Security-Policy');

const phone = '+5491100000001';
await call('POST', '/api/auth/sms', { phone });
let code;
for (let i = 0; i < 30 && !code; i++) {
  code = logs().match(/\[SMS simulado\] \+5491100000001: .*?(\d{6})/)?.[1];
  if (!code) await pause(500);
}
assert.ok(code, 'el código no apareció en los registros');
const { data: { token } } = await call('POST', '/api/auth/register', { phone, email: 'humo@example.com', password: 'clave-de-prueba', code });
await call('POST', '/api/me/business', { businessName: 'Humo', category: 'Kiosco', address: 'Calle 1', city: 'CABA', slug: 'humo' }, token);
await call('POST', '/api/me/items', { kind: 'product', name: 'Yerba', priceArs: 100 }, token);
const { data } = await call('GET', '/api/search?q=yerba', undefined, token);
assert.equal(data.results.length, 1);
console.log('Prueba de humo correcta: web, API y base funcionan juntas.');
