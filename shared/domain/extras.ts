import type { PlanId } from './plans.ts';

export interface Coupon {
  id: string; businessId: string; code: string; percent: number; expiresAt: Date;
  productIds: string[]; serviceIds: string[];
}
export interface Redemption { id: string; couponId: string; userId: string }

export type FeaturedStatus = 'pending' | 'active' | 'expired' | 'cancelled' | 'rejected';
export interface Featured {
  id: string; businessId: string; itemId: string | null; branchId: string | null;
  days: number; totalArs: number; status: FeaturedStatus; startsAt: Date | null; endsAt: Date | null;
}
export const featuredStatus = (f: Featured, now: Date): FeaturedStatus =>
  f.status === 'active' && f.endsAt && f.endsAt <= now ? 'expired' : f.status;

export interface Contact { id: string; userId: string; contactId: string }
export interface Block { id: string; userId: string; blockedId: string }
export interface Report { id: string; reporterId: string; reportedId: string; reason: string; createdAt: Date }
export interface Message {
  id: string; fromId: string; toId: string; kind: 'text' | 'image'; mime: string | null; payload: string; createdAt: Date;
}
export interface Notification { id: string; userId: string; text: string; createdAt: Date }
export interface Branch {
  id: string; businessId: string; name: string; address: string; city: string;
  latitude?: number | null; longitude?: number | null;
}
export interface Downgrade { id: string; at: Date; plan: PlanId }

export interface Tables {
  coupon: Coupon; redemption: Redemption; featured: Featured; contact: Contact; block: Block;
  report: Report; message: Message; notification: Notification; branch: Branch; downgrade: Downgrade;
}
