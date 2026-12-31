import { api } from '../api.ts';
import { CartBox, ItemRow, type CartState, type Offer, type ShopRef } from '../items.tsx';
import { Empty, Field, Form } from '../ui.tsx';

interface Result extends Offer { featured: boolean; business: ShopRef & { address: string; city: string } }

export interface LastSearch { q: string; city: string; results: Result[] | null }

/** `last` vive en la app para que no se pierda la búsqueda al visitar un comercio. */
export function Search({ cart, setCart, last, setLast }: CartState & { last: LastSearch; setLast: (s: LastSearch) => void }) {
  const { q, city, results } = last;
  return (
    <>
      <h1>¿Qué estás buscando?</h1>
      <Form className="searchbar" submit="Buscar" onSubmit={async (f) => {
        const found = await api.get(`/search?q=${encodeURIComponent(f.q)}&city=${encodeURIComponent(f.city)}`);
        setLast({ q: f.q, city: f.city, results: found.results });
      }}>
        <Field label="Producto o servicio" name="q" minLength={2} placeholder="Corte de pelo, yerba…" defaultValue={q} />
        <Field label="Ciudad" name="city" required={false} defaultValue={city} />
      </Form>

      <CartBox cart={cart} setCart={setCart} />

      {results?.length === 0 && <Empty>No encontramos resultados. Probá con otra palabra o sin la ciudad.</Empty>}
      <ul className="list">
        {results?.map((r) => (
          <ItemRow key={r.id} item={r} shop={r.business} featured={r.featured} cart={cart} setCart={setCart}
            subtitle={<p><a href={`#/local/${r.business.slug}`}>{r.business.businessName}</a>, {r.business.address}, {r.business.city}</p>} />
        ))}
      </ul>
    </>
  );
}
