import { applyCoupon } from '../../shared/domain/pricing.ts';
import type { Store } from './store.ts';
import { HttpError } from './validate.ts';

interface Purchase {
  code: unknown; businessId: string; userId: string; now: Date; kind: 'product' | 'booking';
  lines: { itemId: string; totalArs: number }[];
}

/** Calcula el descuento y marca el cupón como usado. `release` lo libera si la operación falla. */
export async function redeem(store: Store, { code, businessId, userId, now, kind, lines }: Purchase) {
  if (code === undefined || code === '') return { discountArs: 0, release: async () => {} };
  const [coupon] = typeof code === 'string' ? await store.table('coupon').list({ businessId, code: code.trim().toUpperCase() }) : [];
  if (!coupon) throw new HttpError(400, 'Ese cupón no existe en este comercio.');
  const allowed = kind === 'product' ? coupon.productIds : coupon.serviceIds;
  const eligible = lines.filter((l) => allowed.includes(l.itemId));
  let discountArs = 0;
  try {
    for (const line of eligible.length ? eligible : lines) {
      const final = applyCoupon({ ...coupon, usedByUserIds: [] }, { userId, kind, itemId: line.itemId, priceArs: line.totalArs, now });
      discountArs += line.totalArs - final;
    }
  } catch (error) { throw new HttpError(400, (error as Error).message); }
  const id = `${coupon.id}:${userId}`;
  if (!(await store.table('redemption').insert({ id, couponId: coupon.id, userId }))) throw new HttpError(409, 'Ya usaste este cupón.');
  return { discountArs, release: async () => { await store.table('redemption').remove(id); } };
}
