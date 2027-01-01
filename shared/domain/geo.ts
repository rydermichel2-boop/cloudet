export interface Location { latitude: number; longitude: number }
/** Las dos en null: el lugar todavía no marcó su ubicación. */
export type MaybeLocation = Location | { latitude: null; longitude: null };

export const isLocation = (latitude: unknown, longitude: unknown): boolean =>
  typeof latitude === 'number' && typeof longitude === 'number' && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;

/** Distancia en línea recta (fórmula del semiverseno). */
export function distanceKm(a: Location, b: Location): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
