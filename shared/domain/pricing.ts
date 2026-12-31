export const FEATURED = { dailyArs: 400, minDays: 1, maxDays: 45, discountFromDays: 7, discountPercent: 10 } as const;

export function quoteFeatured(days: number, startsAt: Date) {
  if (!Number.isInteger(days) || days < FEATURED.minDays || days > FEATURED.maxDays) {
    throw new RangeError(`Elegí entre ${FEATURED.minDays} y ${FEATURED.maxDays} días.`);
  }
  const subtotalArs = days * FEATURED.dailyArs;
  const discountArs = days >= FEATURED.discountFromDays ? (subtotalArs * FEATURED.discountPercent) / 100 : 0;
  return {
    days, unitRateArs: FEATURED.dailyArs, discountArs, totalArs: subtotalArs - discountArs,
    startsAt, endsAt: new Date(startsAt.getTime() + days * 86_400_000),
  };
}

export interface Coupon {
  percent: number; expiresAt: Date;
  productIds: string[]; serviceIds: string[]; // a qué aplica
  usedByUserIds: string[];
}

export function applyCoupon(
  coupon: Coupon,
  use: { userId: string; kind: 'product' | 'booking'; itemId: string; priceArs: number; now: Date },
): number {
  if (!(coupon.percent > 0 && coupon.percent <= 100)) throw new Error('El porcentaje del cupón no es válido.');
  if (use.now > coupon.expiresAt) throw new Error('El cupón está vencido.');
  if (coupon.usedByUserIds.includes(use.userId)) throw new Error('Ya usaste este cupón.');
  const allowed = use.kind === 'product' ? coupon.productIds : coupon.serviceIds;
  if (!allowed.includes(use.itemId)) throw new Error('El cupón no aplica a esta compra o reserva.');
  return Math.round((use.priceArs * (100 - coupon.percent)) / 100);
}
