import { createApp } from './server/app.ts';
import { memoryStore } from './server/store.ts';

const { AUTH_SECRET, DATABASE_URL, SMS_MODE, PORT = '3000', NODE_ENV, ADMIN_PHONES = '' } = process.env;
if (!AUTH_SECRET || AUTH_SECRET.length < 32) throw new Error('Definí AUTH_SECRET con 32 caracteres o más.');
if (NODE_ENV === 'production' && !DATABASE_URL) throw new Error('En producción hace falta DATABASE_URL.');
// Todavía no hay proveedor de SMS: el modo consola es solo para desarrollo.
if (SMS_MODE !== 'console' || NODE_ENV === 'production') throw new Error('Falta integrar un proveedor de SMS (en desarrollo: SMS_MODE=console).');

const store = DATABASE_URL ? (await import('./server/prisma-store.ts')).prismaStore() : memoryStore();

createApp({
  store,
  secret: AUTH_SECRET,
  adminPhones: ADMIN_PHONES.split(',').map((p) => p.trim()).filter(Boolean),
  sendSms: async (phone, message) => console.log(`[SMS simulado] ${phone}: ${message}`),
}).listen(Number(PORT), () => console.log(`API en el puerto ${PORT}${DATABASE_URL ? '' : ' (datos en memoria)'}`));
