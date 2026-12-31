import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app.ts';
import { memoryStore } from '../server/store.ts';

export async function setup() {
  const messages: string[] = [];
  let time = Date.parse('2027-01-01T12:00:00Z');
  const store = memoryStore();
  const server = createApp({
    store, adminPhones: ['+5491100000003'], messageKey: Buffer.alloc(32, 7), secret: 'x'.repeat(32), now: () => new Date(time),
    sendSms: async (_phone, message) => { messages.push(message); },
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: object, token?: string) => {
    const response = await fetch(base + path, {
      method, body: body ? JSON.stringify(body) : undefined,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const json = response.headers.get('content-type')?.startsWith('application/json');
    return { status: response.status, data: (json ? await response.json() : await response.text()) as any };
  };
  const code = () => messages.at(-1)!.match(/\d{6}/)![0];
  const register = async (phone: string, email: string) => {
    await call('POST', '/api/auth/sms', { phone });
    return call('POST', '/api/auth/register', { phone, email, password: 'clave-segura', code: code() });
  };
  return { store, call, register, code, messages, server, advance: (ms: number) => { time += ms; } };
}

export const shop = { businessName: 'Local', category: 'Kiosco', address: 'Calle 1', city: 'CABA', slug: 'local' };
