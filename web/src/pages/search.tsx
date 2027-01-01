import { useMemo } from 'react';
import type { Location } from '../../../shared/domain/geo.ts';
import { api } from '../api.ts';
import { CartBox, ItemRow, type CartState, type Offer, type ShopRef } from '../items.tsx';
import { LazyMap } from '../lazy-map.tsx';
import type { Pin } from '../map.tsx';
import { currentPosition } from '../position.ts';
import { Empty, Field, Form, useAction } from '../ui.tsx';

interface Result extends Offer {
  featured: boolean; distanceKm: number | null;
  business: ShopRef & { address: string; city: string };
  places: (Location & { name: string | null; address: string; city: string })[];
}

export interface LastSearch { q: string; city: string; results: Result[] | null; here: Location | null; map: boolean }
export const NO_SEARCH: LastSearch = { q: '', city: '', results: null, here: null, map: false };

const away = (km: number) => (km < 0.1 ? 'a menos de 100 m' : `a ${km.toLocaleString('es-AR')} km`);

async function find(q: string, city: string, here: Location | null): Promise<Result[]> {
  const where = here ? `&lat=${here.latitude}&lng=${here.longitude}` : '';
  return (await api.get(`/search?q=${encodeURIComponent(q)}&city=${encodeURIComponent(city)}${where}`)).results;
}

/** `last` vive en la app para que no se pierda la búsqueda al visitar un comercio. */
export function Search({ cart, setCart, last, setLast }: CartState & { last: LastSearch; setLast: (s: LastSearch) => void }) {
  const { q, city, results, here, map } = last;
  const { busy, run, status } = useAction();
  const withoutPlace = new Set(results?.filter((r) => r.places.length === 0).map((r) => r.business.slug)).size;

  const pins = useMemo<Pin[]>(() => {
    const found = new Map<string, Pin>();
    // Va primero para que los locales queden por encima.
    if (here) found.set('me', { ...here, key: 'me', title: 'Estás acá', me: true });
    for (const r of results ?? []) {
      for (const p of r.places) {
        const key = `${r.business.slug}/${p.name ?? ''}`;
        found.set(key, {
          key, latitude: p.latitude, longitude: p.longitude, detail: `${p.address}, ${p.city}`, href: `#/local/${r.business.slug}`,
          title: p.name ? `${r.business.businessName} (${p.name})` : r.business.businessName,
        });
      }
    }
    return [...found.values()];
  }, [results, here]);

  // Se redondea a unos 100 metros: alcanza para ordenar y no revela el punto exacto.
  const locate = () => run(async () => {
    const position = await currentPosition();
    const round = (n: number) => Math.round(n * 1000) / 1000;
    const next = { latitude: round(position.latitude), longitude: round(position.longitude) };
    setLast({ ...last, here: next, results: await find(q, city, next) });
  });

  return (
    <>
      <h1>¿Qué estás buscando?</h1>
      <Form className="searchbar" submit="Buscar" onSubmit={async (f) => {
        setLast({ ...last, q: f.q, city: f.city, results: await find(f.q, f.city, here) });
      }}>
        <Field label="Producto o servicio" name="q" minLength={2} placeholder="Corte de pelo, yerba…" defaultValue={q} />
        <Field label="Ciudad" name="city" required={false} defaultValue={city} />
      </Form>

      <CartBox cart={cart} setCart={setCart} />

      {results?.length === 0 && <Empty>No encontramos resultados. Probá con otra palabra o sin la ciudad.</Empty>}
      {!!results?.length && (
        <>
          <div className="actions">
            <button disabled={busy} onClick={locate}>{here ? 'Actualizar mi ubicación' : 'Ordenar por cercanía'}</button>
            <button disabled={busy} aria-expanded={map} onClick={() => setLast({ ...last, map: !map })}>{map ? 'Ocultar el mapa' : 'Ver en el mapa'}</button>
          </div>
          <p className="muted"><small>Tu ubicación se usa solo para ordenar los resultados. No la guardamos.</small></p>
          {status}
          {map && (
            <>
              <LazyMap pins={pins} fit={pins.map((p) => `${p.key}@${p.latitude},${p.longitude}`).join('|')} />
              {withoutPlace > 0 && <p className="muted">{withoutPlace === 1 ? 'Un comercio todavía no marcó' : `${withoutPlace} comercios todavía no marcaron`} su ubicación.</p>}
            </>
          )}
        </>
      )}
      <ul className="list">
        {results?.map((r) => (
          <ItemRow key={r.id} item={r} shop={r.business} featured={r.featured} cart={cart} setCart={setCart}
            subtitle={<p><a href={`#/local/${r.business.slug}`}>{r.business.businessName}</a>, {r.business.address}, {r.business.city}{r.distanceKm !== null && <strong>, {away(r.distanceKm)}</strong>}</p>} />
        ))}
      </ul>
    </>
  );
}
