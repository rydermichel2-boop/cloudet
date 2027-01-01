import type { Location } from '../../shared/domain/geo.ts';

/** Pide la ubicación al navegador (solo funciona con HTTPS o en localhost). */
export const currentPosition = () => new Promise<Location>((resolve, reject) => {
  const fail = () => reject(new Error('No pudimos obtener tu ubicación. Revisá el permiso del navegador.'));
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }), fail, { timeout: 10_000 },
  );
});
