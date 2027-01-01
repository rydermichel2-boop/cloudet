import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAddBranch, canAddProduct, canBook, effectivePlan, freeDowngradeExcess, productsToCsv } from '../shared/domain/plans.ts';
import { applyCoupon, quoteFeatured } from '../shared/domain/pricing.ts';
import { canModifyBooking, canReview, changeOrderStatus } from '../shared/domain/activity.ts';
import { assertUnique, matchContacts, normalizePhone, upgradeToBusiness } from '../shared/domain/accounts.ts';
import { createChallenge, verifyCode } from '../backend/server/sms-code.ts';

const at = (iso: string) => new Date(iso);

test('límites de planes', () => {
  assert.equal(canAddProduct('free', 29), true);
  assert.equal(canAddProduct('free', 30), false);
  assert.equal(canBook('free', 15), false);
  assert.equal(canAddBranch('premium', 4), true);
  assert.equal(canAddBranch('premium', 5), false);
});

test('7 días de gracia', () => {
  const paid = at('2027-01-01T00:00:00Z');
  assert.equal(effectivePlan('starter', paid, at('2027-01-08T00:00:00Z')), 'starter');
  assert.equal(effectivePlan('starter', paid, at('2027-01-08T00:00:01Z')), 'free');
});

test('baja a Gratis', () => {
  const base = {
    downgradedAt: at('2027-01-10T12:00:00Z'),
    productIds: Array.from({ length: 35 }, (_, i) => `p${i}`),
    confirmedBookings: [
      ...Array.from({ length: 20 }, (_, i) => ({ id: `ene${i}`, startsAt: at('2027-01-20T12:00:00Z') })),
      ...Array.from({ length: 18 }, (_, i) => ({ id: `feb${i}`, startsAt: at('2027-02-20T12:00:00Z') })),
    ],
  };
  assert.deepEqual(freeDowngradeExcess({ ...base, now: at('2027-01-11T11:00:00Z') }), { productIds: [], bookingIds: [] });
  const excess = freeDowngradeExcess({ ...base, now: at('2027-01-11T12:00:00Z') });
  assert.equal(excess.productIds.length, 5);
  assert.equal(excess.bookingIds.length, 3);
  assert.ok(excess.bookingIds.every((id) => id.startsWith('feb')));
});

test('CSV sin fórmulas', () => {
  assert.match(productsToCsv([{ name: '=1+1', priceArs: 10 }]), /"'=1\+1"/);
});

test('precio de destacados', () => {
  const now = at('2027-01-01T00:00:00Z');
  assert.deepEqual([1, 6, 7, 45].map((d) => quoteFeatured(d, now).totalArs), [400, 2400, 2520, 16200]);
  assert.throws(() => quoteFeatured(0, now));
  assert.throws(() => quoteFeatured(46, now));
});

test('cupón de un solo uso', () => {
  const coupon = { percent: 20, expiresAt: at('2027-02-01T00:00:00Z'), productIds: ['a'], serviceIds: [], usedByUserIds: ['u2'] };
  const use = { userId: 'u1', kind: 'product' as const, itemId: 'a', priceArs: 1000, now: at('2027-01-01T00:00:00Z') };
  assert.equal(applyCoupon(coupon, use), 800);
  assert.throws(() => applyCoupon(coupon, { ...use, userId: 'u2' }));
  assert.throws(() => applyCoupon(coupon, { ...use, itemId: 'b' }));
});

test('pedidos, turnos y reseñas', () => {
  assert.equal(changeOrderStatus('pending', 'cancelled', 'customer'), 'cancelled');
  assert.throws(() => changeOrderStatus('in_process', 'cancelled', 'customer'));
  assert.throws(() => changeOrderStatus('pending', 'in_process', 'customer'));
  const start = at('2027-01-01T15:00:00Z');
  assert.equal(canModifyBooking('scheduled', 'customer', start, at('2027-01-01T12:00:00Z')), true);
  assert.equal(canModifyBooking('scheduled', 'customer', start, at('2027-01-01T12:00:01Z')), false);
  assert.equal(canReview({ orders: ['pending'], bookings: ['done'] }), true);
  assert.equal(canReview({ orders: ['cancelled'], bookings: [] }), false);
});

test('cuentas y contactos', () => {
  const existing = [{ phone: '+5491100000000', email: 'a@b.com' }];
  assert.throws(() => assertUnique({ phone: '+54 9 11 0000-0000', email: 'x@y.com' }, existing));
  assert.throws(() => assertUnique({ phone: '+5491100000001', email: 'A@B.com ' }, existing));
  const data = { businessName: 'Local', category: 'Kiosco', address: 'Calle 1', city: 'CABA', slug: 'local-1' };
  const business = upgradeToBusiness({ type: 'person', ...existing[0] }, data);
  assert.equal(business.type, 'business');
  assert.throws(() => upgradeToBusiness(business, data));
  assert.deepEqual(matchContacts(['+54 9 11 0000-0000', '123'], [{ id: 'u1', phone: '+5491100000000' }], new Set()), ['u1']);
});

test('código SMS', () => {
  const now = at('2027-01-01T00:00:00Z');
  const { code, challenge } = createChallenge('secreto-de-prueba', now);
  const wrong = code === '000000' ? '111111' : '000000';
  let current = challenge;
  for (let i = 0; i < 5; i++) current = verifyCode(current, wrong, 'secreto-de-prueba', now).challenge;
  assert.equal(verifyCode(current, code, 'secreto-de-prueba', now).ok, false);
  assert.equal(verifyCode(challenge, code, 'secreto-de-prueba', now).ok, true);
  assert.equal(verifyCode(challenge, code, 'secreto-de-prueba', at('2027-01-01T00:10:01Z')).ok, false);
});

test('teléfonos argentinos: una sola forma para el mismo número', () => {
  for (const written of ['+54 9 11 2345-6789', '+54 11 2345 6789', '+54 (011) 2345.6789', '+54 9 011 2345 6789']) {
    assert.equal(normalizePhone(written), '+5491123456789', written);
  }
  assert.equal(normalizePhone('+54 9 2944 12 3456'), '+5492944123456');
  assert.equal(normalizePhone('+598 94 123 456'), '+59894123456');
  for (const wrong of ['+54 9 11 15 2345 6789', '+54 9 11 2345 678', '1123456789']) {
    assert.throws(() => normalizePhone(wrong), wrong);
  }
});
