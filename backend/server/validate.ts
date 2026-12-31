// Validación mínima sin dependencias. Reemplazar por esquemas Zod al instalar paquetes.
import type { ItemData } from '../../shared/domain/catalog.ts';
import { normalizeEmail, normalizePhone, type BusinessData } from '../../shared/domain/accounts.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export function text(body: Record<string, unknown>, key: string, max = 120): string {
  const value = body[key];
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new HttpError(400, `Revisá el campo "${key}".`);
  return value.trim();
}

export function phone(body: Record<string, unknown>): string {
  try { return normalizePhone(text(body, 'phone', 30)); }
  catch (error) { throw new HttpError(400, (error as Error).message); }
}

export function email(body: Record<string, unknown>): string {
  const value = normalizeEmail(text(body, 'email', 254));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new HttpError(400, 'El mail no es válido.');
  return value;
}

export function password(body: Record<string, unknown>): string {
  const value = body.password;
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) {
    throw new HttpError(400, 'La contraseña debe tener entre 8 y 128 caracteres.');
  }
  return value;
}

export const business = (body: Record<string, unknown>): BusinessData => ({
  businessName: text(body, 'businessName'), category: text(body, 'category'),
  address: text(body, 'address', 200), city: text(body, 'city'), slug: text(body, 'slug', 60),
});

export function item(body: Record<string, unknown>): ItemData {
  const { kind, priceArs, description = '' } = body;
  if (kind !== 'product' && kind !== 'service') throw new HttpError(400, 'Elegí si es un producto o un servicio.');
  if (typeof priceArs !== 'number' || !Number.isInteger(priceArs) || priceArs < 1 || priceArs > 1_000_000_000) {
    throw new HttpError(400, 'El precio debe ser un número entero de pesos.');
  }
  if (typeof description !== 'string' || description.length > 1000) throw new HttpError(400, 'Revisá el campo "description".');
  return { kind, name: text(body, 'name'), description: description.trim(), priceArs };
}
