import type { BookingStatus, OrderStatus } from './activity.ts';

export interface OrderLine { itemId: string; name: string; priceArs: number; quantity: number }
/** Nombre y precio se copian al comprar: cambiar el catálogo no altera lo ya pedido. */
export interface Order {
  id: string; businessId: string; customerId: string; status: OrderStatus;
  lines: OrderLine[]; discountArs: number; totalArs: number; createdAt: Date;
}
export interface ServiceBooking {
  id: string; businessId: string; customerId: string; status: BookingStatus;
  itemId: string; name: string; priceArs: number; startsAt: Date; createdAt: Date;
  staffId: string | null; staffName: string | null;
}

export interface Review {
  businessId: string; customerId: string; rating: number; comment: string; updatedAt: Date;
}
