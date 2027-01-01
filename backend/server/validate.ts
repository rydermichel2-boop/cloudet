// Validación mínima sin dependencias. Reemplazar por esquemas Zod al instalar paquetes.
import { isLocation, type Location, type MaybeLocation } from '../../shared/domain/geo.ts';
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

export function orderLines(body: Record<string, unknown>): { itemId: string; quantity: number }[] {
  const invalid = () => new HttpError(400, 'Revisá los productos del pedido.');
  const { items } = body;
  if (!Array.isArray(items) || items.length < 1 || items.length > 30) throw invalid();
  const lines = items.map((line: any) => {
    const { itemId, quantity } = line ?? {};
    if (typeof itemId !== 'string' || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw invalid();
    return { itemId, quantity: quantity as number };
  });
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length) throw invalid();
  return lines;
}

/** Fecha ISO con zona horaria explícita y posterior a ahora. */
export function futureDate(body: Record<string, unknown>, key: string, now: Date): Date {
  const value = text(body, key, 40);
  const date = new Date(value);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(value) || !(date.getTime() > now.getTime()) || date.getTime() % 60_000 !== 0) {
    throw new HttpError(400, 'Elegí una fecha y hora futura.');
  }
  return date;
}

export function review(body: Record<string, unknown>): { rating: number; comment: string } {
  const { rating, comment = '' } = body;
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new HttpError(400, 'Elegí de 1 a 5 estrellas.');
  }
  if (typeof comment !== 'string' || comment.length > 1000) throw new HttpError(400, 'El comentario es demasiado largo.');
  return { rating, comment: comment.trim() };
}

/** Latitud y longitud, o las dos en null para quitar la ubicación. */
export function location(body: Record<string, unknown>): MaybeLocation {
  const { latitude, longitude } = body;
  if (latitude === null && longitude === null) return { latitude, longitude };
  if (!isLocation(latitude, longitude)) throw new HttpError(400, 'La ubicación no es válida.');
  return { latitude, longitude } as Location;
}

/** `?lat=&lng=` opcionales; si viene uno, tienen que venir bien los dos. */
export function queryLocation(params: URLSearchParams): Location | null {
  if (!params.has('lat') && !params.has('lng')) return null;
  const number = (key: string) => (params.get(key) ? Number(params.get(key)) : NaN);
  return location({ latitude: number('lat'), longitude: number('lng') }) as Location;
}
