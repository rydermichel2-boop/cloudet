export type ItemKind = 'product' | 'service';
export interface ItemData { kind: ItemKind; name: string; description: string; priceArs: number }
export type Item = ItemData & { id: string; businessId: string };
export type SearchResult = ItemData & {
  id: string;
  business: { businessName: string; slug: string; address: string; city: string; latitude?: number | null; longitude?: number | null };
};

/** Para buscar sin distinguir mayúsculas ni tildes. */
export const searchable = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
