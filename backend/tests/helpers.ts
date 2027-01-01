import type { AddressInfo } from 'node:net';
import { createApp, type Deps } from '../server/app.ts';
import { after } from 'node:test';
import { memoryStore, type Store } from '../server/store.ts';

// Con TEST_DATABASE_URL los mismos tests corren contra PostgreSQL. Vacía esa base: usá una solo de pruebas.
async function createStore(): Promise<Store> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return memoryStore();
  const { PrismaClient } = await import('@prisma/client');
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { prismaStore } = await import('../server/prisma-store.ts');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  const tables = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename::text AS tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await db.$disconnect();
  const store = prismaStore(url);
  after(() => store.close());
  return store;
}

export async function setup(options: Partial<Deps> = {}) {
  const messages: string[] = [];
  let time = Date.parse('2027-01-01T12:00:00Z');
  const store = await createStore();
  const server = createApp({
    store, adminPhones: ['+5491100000003'], messageKey: Buffer.alloc(32, 7), secret: 'x'.repeat(32), now: () => new Date(time),
    sendSms: async (_phone, message) => { messages.push(message); },
    ...options,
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
  /** Cuentas de clientes extra. Adelanta el reloj para no chocar con el límite de SMS y después lo devuelve. */
  const customers = async (count: number) => {
    const accounts: { token: string; id: string }[] = [];
    for (let i = 0; i < count; i++) {
      time += 3_600_000;
      const { data } = await register(`+54911200000${String(i).padStart(2, '0')}`, `c${i}@x.com`);
      accounts.push({ token: data.token, id: data.user.id });
    }
    time -= count * 3_600_000;
    return accounts;
  };
  return { store, call, register, customers, code, messages, server, advance: (ms: number) => { time += ms; } };
}

export const shop = { businessName: 'Local', category: 'Kiosco', address: 'Calle 1', city: 'CABA', slug: 'local' };
