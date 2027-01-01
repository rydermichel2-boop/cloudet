// Lugares de cada comercio para el mapa: casa central y, con Premium, sus sucursales.
import { distanceKm, isLocation, type Location } from '../../shared/domain/geo.ts';
import { effectivePlan } from '../../shared/domain/plans.ts';
import type { SearchResult } from '../../shared/domain/catalog.ts';
import type { Store } from './store.ts';

export interface Place extends Location { name: string | null; address: string; city: string }

export async function withPlaces<T extends SearchResult>(store: Store, results: T[], here: Location | null, now: Date) {
  const premium = new Map((await store.listPaidBusinesses())
    .filter((b) => effectivePlan(b.plan, b.paidUntil, now) === 'premium')
    .map((b) => [b.id, b.slug]));
  const branches = new Map<string, Place[]>();
  for (const b of premium.size ? await store.table('branch').list() : []) {
    const slug = premium.get(b.businessId);
    if (!slug || !isLocation(b.latitude, b.longitude)) continue;
    const place = { name: b.name, address: b.address, city: b.city, latitude: b.latitude!, longitude: b.longitude! };
    branches.set(slug, [...(branches.get(slug) ?? []), place]);
  }

  return results.map((result) => {
    const { slug, address, city, latitude, longitude } = result.business;
    const places: Place[] = [
      ...(isLocation(latitude, longitude) ? [{ name: null, address, city, latitude: latitude!, longitude: longitude! }] : []),
      ...(branches.get(slug) ?? []),
    ];
    const distance = here && places.length ? Math.min(...places.map((p) => distanceKm(here, p))) : null;
    // Las coordenadas viajan solo en `places`.
    return { ...result, business: { businessName: result.business.businessName, slug, address, city }, places, distanceKm: distance };
  });
}
