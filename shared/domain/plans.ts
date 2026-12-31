export type PlanId = 'free' | 'starter' | 'premium';

export const PLANS = {
  free: { name: 'Gratis', monthlyArs: 0, maxProducts: 30, maxServices: Infinity, maxMonthlyBookings: 15, maxBranches: 1, maxSellersPerBranch: 0, staffBookings: false },
  starter: { name: 'Starter', monthlyArs: 15000, maxProducts: Infinity, maxServices: Infinity, maxMonthlyBookings: Infinity, maxBranches: 1, maxSellersPerBranch: 0, staffBookings: false },
  premium: { name: 'Premium', monthlyArs: 30000, maxProducts: Infinity, maxServices: Infinity, maxMonthlyBookings: Infinity, maxBranches: 5, maxSellersPerBranch: 5, staffBookings: true },
} as const;

export const GRACE_DAYS = 7;
export const EXPORT_WINDOW_HOURS = 24;
const DAY = 86_400_000;

export const canAddProduct = (plan: PlanId, current: number) => current < PLANS[plan].maxProducts;
export const canBook = (plan: PlanId, bookedThatMonth: number) => bookedThatMonth < PLANS[plan].maxMonthlyBookings;
export const canAddBranch = (plan: PlanId, current: number) => current < PLANS[plan].maxBranches;
export const canAddSeller = (plan: PlanId, currentInBranch: number) => currentInBranch < PLANS[plan].maxSellersPerBranch;

/** Plan vigente: un plan pago vencido se conserva durante los días de gracia. */
export function effectivePlan(plan: PlanId, paidUntil: Date | null, now: Date): PlanId {
  if (plan === 'free') return 'free';
  if (!paidUntil) return 'free';
  return now.getTime() <= paidUntil.getTime() + GRACE_DAYS * DAY ? plan : 'free';
}

const monthFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit' });
export const monthKey = (date: Date) => monthFormat.format(date);

function pickRandom<T>(items: T[], count: number, random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

export interface Booking { id: string; startsAt: Date }

/**
 * Qué sobra al bajar a Gratis. No borra nada: devuelve los ids para que el servidor
 * actúe (ocultar o eliminar) y avise a cada cliente afectado.
 * Ejecutarlo UNA sola vez y guardar el resultado: es aleatorio.
 */
export function freeDowngradeExcess(input: {
  downgradedAt: Date; now: Date; productIds: string[]; confirmedBookings: Booking[]; random?: () => number;
}): { productIds: string[]; bookingIds: string[] } {
  const { downgradedAt, now, productIds, confirmedBookings, random = Math.random } = input;
  if (now.getTime() < downgradedAt.getTime() + EXPORT_WINDOW_HOURS * 3_600_000) return { productIds: [], bookingIds: [] };

  const { maxProducts, maxMonthlyBookings } = PLANS.free;
  const keptProducts = new Set(pickRandom(productIds, maxProducts, random));

  const byMonth = new Map<string, Booking[]>();
  for (const booking of confirmedBookings) {
    const key = monthKey(booking.startsAt);
    if (key <= monthKey(downgradedAt)) continue; // el mes en curso se respeta
    byMonth.set(key, [...(byMonth.get(key) ?? []), booking]);
  }
  const bookingIds: string[] = [];
  for (const list of byMonth.values()) {
    const kept = new Set(pickRandom(list, maxMonthlyBookings, random).map((b) => b.id));
    bookingIds.push(...list.filter((b) => !kept.has(b.id)).map((b) => b.id));
  }
  return { productIds: productIds.filter((id) => !keptProducts.has(id)), bookingIds };
}

/** CSV de respaldo; neutraliza celdas que una planilla leería como fórmula. */
export function productsToCsv(products: { name: string; priceArs: number; description?: string }[]): string {
  const cell = (value: string | number) => {
    const text = String(value);
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const rows = products.map((p) => [p.name, p.priceArs, p.description ?? ''].map(cell).join(','));
  return ['nombre,precio_ars,descripcion', ...rows].join('\r\n');
}
