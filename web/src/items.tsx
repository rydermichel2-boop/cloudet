import { useState } from 'react';
import { api } from './api.ts';
import { Field, Form, money, Price, toIso, useAction, useLoad } from './ui.tsx';

export interface Offer { id: string; kind: 'product' | 'service'; name: string; description: string; priceArs: number }
export interface ShopRef { slug: string; businessName: string }
export type Cart = { slug: string; shop: string; lines: { item: Offer; quantity: number }[] };
export interface CartState { cart: Cart | null; setCart: (c: Cart | null) => void }

/** Un producto o servicio, con su botón para pedirlo o reservarlo. */
export function ItemRow({ item, shop, subtitle, featured, cart, setCart }: CartState & {
  item: Offer; shop: ShopRef; subtitle?: React.ReactNode; featured?: boolean;
}) {
  const [booking, setBooking] = useState(false);

  function add() {
    if (cart && cart.slug !== shop.slug && !confirm(`Cada pedido es de un solo comercio. ¿Vaciar el pedido de ${cart.shop}?`)) return;
    const lines = cart?.slug === shop.slug ? cart.lines : [];
    const found = lines.find((l) => l.item.id === item.id);
    setCart({ slug: shop.slug, shop: shop.businessName, lines: found
      ? lines.map((l) => (l === found ? { item, quantity: Math.min(99, l.quantity + 1) } : l))
      : [...lines, { item, quantity: 1 }] });
  }

  return (
    <li>
      <div className="row">
        <div>
          <h3>{item.name} {featured && <span className="chip">Destacado</span>}</h3>
          {subtitle}
          {item.description && <p className="muted">{item.description}</p>}
        </div>
        <Price value={item.priceArs} />
      </div>
      <div className="actions">
        {item.kind === 'product'
          ? <button className="primary" onClick={add}>Agregar al pedido</button>
          : <button className="primary" onClick={() => setBooking(!booking)}>Reservar turno</button>}
      </div>
      {booking && <Booking item={item} />}
    </li>
  );
}

export function CartBox({ cart, setCart }: CartState) {
  const { busy, run, status } = useAction();
  const [coupon, setCoupon] = useState('');
  if (!cart) return null;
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

function Booking({ item }: { item: Offer }) {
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
