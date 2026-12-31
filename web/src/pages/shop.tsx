import { api } from '../api.ts';
import { CartBox, ItemRow, type CartState, type Offer, type ShopRef } from '../items.tsx';
import { Empty, Field, Form, Loaded, useAction, useLoad } from '../ui.tsx';

interface Page { business: ShopRef & { category: string; address: string; city: string }; items: Offer[] }

export function Shop({ slug, cart, setCart }: CartState & { slug: string }) {
  const page = useLoad<Page>(`/businesses/${slug}`);
  return (
    <Loaded state={page}>{({ business, items }) => (
      <>
        <h1>{business.businessName}</h1>
        <p className="muted">{business.category}, {business.address}, {business.city}</p>
        <CartBox cart={cart} setCart={setCart} />
        {(['product', 'service'] as const).map((kind) => {
          const list = items.filter((i) => i.kind === kind);
          return list.length > 0 && (
            <section key={kind}>
              <h2>{kind === 'product' ? 'Productos' : 'Turnos'}</h2>
              <ul className="list">{list.map((i) => <ItemRow key={i.id} item={i} shop={business} cart={cart} setCart={setCart} />)}</ul>
            </section>
          );
        })}
        {items.length === 0 && <Empty>Este comercio todavía no cargó productos ni servicios.</Empty>}
        <Reviews slug={business.slug} />
      </>
    )}</Loaded>
  );
}

function Reviews({ slug }: { slug: string }) {
  const reviews = useLoad(`/businesses/${slug}/reviews`);
  const { run, status } = useAction();
  return (
    <>
      <div className="actions">
        <button onClick={() => run(() => api.put(`/favorites/${slug}`), 'Guardado en favoritos.')}>Guardar en favoritos</button>
        <button onClick={() => run(async () => {
          const { id } = await api.put(`/contacts/${slug}`);
          location.hash = `#/mensajes/${id}`;
        })}>Enviar mensaje</button>
      </div>
      {status}
      <h2>Reseñas</h2>
      <Loaded state={reviews}>{(data) => (data.count === 0 ? <Empty>Todavía no tiene reseñas.</Empty> : <>
        <p>{data.average} de 5, sobre {data.count} {data.count === 1 ? 'reseña' : 'reseñas'}.</p>
        {data.reviews.map((r: any, i: number) => (
          <p key={i}>
            <span aria-label={`${r.rating} de 5`}>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span> {r.comment}
            {r.mine && <button className="link" onClick={() => run(async () => { await api.del(`/businesses/${slug}/review`); await reviews.reload(); })}>Borrar mi reseña</button>}
          </p>
        ))}
      </>)}</Loaded>
      <details>
        <summary>Escribir o editar mi reseña</summary>
        <Form submit="Publicar reseña" done="Reseña publicada." onSubmit={async (f) => {
          await api.put(`/businesses/${slug}/review`, { rating: Number(f.rating), comment: f.comment });
          await reviews.reload();
        }}>
          <label className="field"><span>Puntaje</span>
            <select name="rating">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} de 5</option>)}</select>
          </label>
          <label className="field"><span>Comentario</span><textarea name="comment" maxLength={1000} /></label>
        </Form>
      </details>
    </>
  );
}
