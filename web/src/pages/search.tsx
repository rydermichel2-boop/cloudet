import { useState } from 'react';
import { api } from '../api.ts';
import { Empty, Field, Form, Loaded, money, Price, toIso, useAction, useLoad } from '../ui.tsx';

interface Result {
  id: string; kind: 'product' | 'service'; name: string; description: string; priceArs: number; featured: boolean;
  business: { businessName: string; slug: string; address: string; city: string };
}
type Cart = { slug: string; shop: string; lines: { item: Result; quantity: number }[] };

export function Search() {
  const [results, setResults] = useState<Result[] | null>(null);
  const [open, setOpen] = useState('');
  const [cart, setCart] = useState<Cart | null>(null);

  function add(item: Result) {
    const { slug, businessName } = item.business;
    if (cart && cart.slug !== slug && !confirm(`Cada pedido es de un solo comercio. ¿Vaciar el pedido de ${cart.shop}?`)) return;
    const lines = cart?.slug === slug ? cart.lines : [];
    const found = lines.find((l) => l.item.id === item.id);
    setCart({ slug, shop: businessName, lines: found
      ? lines.map((l) => (l === found ? { item, quantity: Math.min(99, l.quantity + 1) } : l))
      : [...lines, { item, quantity: 1 }] });
  }

  return (
    <>
      <h1>¿Qué estás buscando?</h1>
      <Form className="searchbar" submit="Buscar" onSubmit={async (f) => {
        setResults((await api.get(`/search?q=${encodeURIComponent(f.q)}&city=${encodeURIComponent(f.city)}`)).results);
      }}>
        <Field label="Producto o servicio" name="q" minLength={2} placeholder="Corte de pelo, yerba…" />
        <Field label="Ciudad" name="city" required={false} />
      </Form>

      {cart && <CartBox cart={cart} setCart={setCart} />}

      {results?.length === 0 && <Empty>No encontramos resultados. Probá con otra palabra o sin la ciudad.</Empty>}
      <ul className="list">
        {results?.map((r) => (
          <li key={r.id}>
            <div className="row">
              <div>
                <h3>{r.name} {r.featured && <span className="chip">Destacado</span>}</h3>
                <p>{r.business.businessName}, {r.business.address}, {r.business.city}</p>
                {r.description && <p className="muted">{r.description}</p>}
              </div>
              <Price value={r.priceArs} />
            </div>
            <div className="actions">
              {r.kind === 'product'
                ? <button className="primary" onClick={() => add(r)}>Agregar al pedido</button>
                : <button className="primary" onClick={() => setOpen(open === `b${r.id}` ? '' : `b${r.id}`)}>Reservar turno</button>}
              <button onClick={() => setOpen(open === `s${r.id}` ? '' : `s${r.id}`)}>Ver comercio</button>
            </div>
            {open === `b${r.id}` && <Booking item={r} />}
            {open === `s${r.id}` && <Shop slug={r.business.slug} />}
          </li>
        ))}
      </ul>
    </>
  );
}

function CartBox({ cart, setCart }: { cart: Cart; setCart: (c: Cart | null) => void }) {
  const { busy, run, status } = useAction();
  const [coupon, setCoupon] = useState('');
  const total = cart.lines.reduce((sum, l) => sum + l.item.priceArs * l.quantity, 0);
  return (
    <section className="panel">
      <h2>Tu pedido en {cart.shop}</h2>
      {cart.lines.map((l) => (
        <div className="row" key={l.item.id}>
          <span>{l.quantity} × {l.item.name}</span>
          <button className="link" onClick={() => {
            const lines = cart.lines.filter((x) => x !== l);
            setCart(lines.length ? { ...cart, lines } : null);
          }}>Quitar</button>
        </div>
      ))}
      <p><strong>Total: {money(total)}</strong></p>
      <label className="field"><span>Cupón (opcional)</span><input value={coupon} onChange={(e) => setCoupon(e.target.value)} /></label>
      <button className="primary" disabled={busy} onClick={() => run(async () => {
        await api.post('/orders', { items: cart.lines.map((l) => ({ itemId: l.item.id, quantity: l.quantity })), couponCode: coupon });
        setCart(null);
        location.hash = '#/actividad';
      })}>Hacer pedido</button>
      {status}
    </section>
  );
}

function Booking({ item }: { item: Result }) {
  const staff = useLoad<{ staff: { id: string; name: string }[] }>(`/staff?itemId=${item.id}`);
  return (
    <Form className="sub" submit="Confirmar turno" done="Turno reservado. Lo ves en Mi actividad." onSubmit={(f) =>
      api.post('/bookings', { itemId: item.id, startsAt: toIso(f.startsAt), staffId: f.staffId || undefined, couponCode: f.couponCode })}>
      <Field label="Día y hora" name="startsAt" type="datetime-local" />
      {!!staff.data?.staff.length && (
        <label className="field"><span>Quién te atiende</span>
          <select name="staffId">
            <option value="">Cualquiera disponible</option>
            {staff.data.staff.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      )}
      <Field label="Cupón (opcional)" name="couponCode" required={false} />
    </Form>
  );
}

export function Shop({ slug }: { slug: string }) {
  const reviews = useLoad(`/businesses/${slug}/reviews`);
  const { run, status } = useAction();
  return (
    <div className="sub">
      <div className="actions">
        <button onClick={() => run(() => api.put(`/favorites/${slug}`), 'Guardado en favoritos.')}>Guardar en favoritos</button>
        <button onClick={() => run(async () => {
          const { id } = await api.put(`/contacts/${slug}`);
          location.hash = `#/mensajes/${id}`;
        })}>Enviar mensaje</button>
      </div>
      {status}
      <h4>Reseñas</h4>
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
    </div>
  );
}
