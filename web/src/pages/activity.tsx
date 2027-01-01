import { useState } from 'react';
import { api } from '../api.ts';
import { Empty, Field, Form, Loaded, money, Price, toIso, useAction, useLoad, when } from '../ui.tsx';

const ORDER: Record<string, string> = { pending: 'Pendiente', in_process: 'En proceso', delivered: 'Entregado', cancelled: 'Cancelado' };
const BOOKING: Record<string, string> = { scheduled: 'Reserva agendada', done: 'Trabajo terminado', cancelled: 'Cancelado' };

/** `mine`: lo que compré. Si no, lo que recibió mi comercio. */
export function Activity({ mine }: { mine: boolean }) {
  const prefix = mine ? '' : '/me';
  const orders = useLoad(`${prefix}/orders`);
  const bookings = useLoad(`${prefix}/bookings`);
  const { busy, run, status } = useAction();
  const [moving, setMoving] = useState('');

  const act = (path: string, next: string, reload: () => Promise<void>) => run(async () => {
    try { await api.post(path, { status: next }); } finally { await reload(); }
  });
  const cancel = (path: string, reload: () => Promise<void>) => {
    if (confirm('¿Seguro que querés cancelar?')) void act(path, 'cancelled', reload);
  };
  const who = (r: any) => (mine ? `${r.business?.businessName}, ${r.business?.address}` : `Cliente: ${r.customerPhone}`);

  return (
    <>
      <h1>{mine ? 'Mi actividad' : 'Lo que recibiste'}</h1>
      {status}
      <h2>Turnos</h2>
      <Loaded state={bookings}>{(data) => (data.bookings.length === 0 ? <Empty>Todavía no hay turnos.</Empty> :
        <ul className="list">{[...data.bookings].reverse().map((b: any) => (
          <li key={b.id}>
            <div className="row">
              <div>
                <h3>{b.name}</h3>
                <p>{when(b.startsAt)}{b.staffName && `, con ${b.staffName}`}</p>
                <p className="muted">{who(b)}</p>
                <span className={`chip ${b.status}`}>{BOOKING[b.status]}</span>
              </div>
              <Price value={b.priceArs} />
            </div>
            <div className="actions">
              {b.status === 'scheduled' && <>
                {!mine && <button className="primary" disabled={busy} onClick={() => act(`/bookings/${b.id}/status`, 'done', bookings.reload)}>Marcar terminado</button>}
                {new Date(b.startsAt) > new Date() && <>
                  <button onClick={() => setMoving(moving === b.id ? '' : b.id)}>Cambiar horario</button>
                  <button className="danger" disabled={busy} onClick={() => cancel(`/bookings/${b.id}/status`, bookings.reload)}>Cancelar turno</button>
                </>}
              </>}
              {b.status !== 'cancelled' && <button onClick={() => run(() => api.download(`/bookings/${b.id}/calendar.ics`, 'turno.ics'))}>Agregar al calendario</button>}
            </div>
            {moving === b.id && b.status === 'scheduled' && (
              <Form className="sub" submit="Guardar horario" onSubmit={async (f) => {
                await api.put(`/bookings/${b.id}`, { startsAt: toIso(f.startsAt) });
                setMoving('');
                await bookings.reload();
              }}>
                <Field label="Nuevo día y hora" name="startsAt" type="datetime-local" />
                {mine && <p className="muted">Se puede cambiar o cancelar hasta 3 horas antes.</p>}
              </Form>
            )}
          </li>
        ))}</ul>)}</Loaded>

      <h2>Pedidos</h2>
      <Loaded state={orders}>{(data) => (data.orders.length === 0 ? <Empty>Todavía no hay pedidos.</Empty> :
        <ul className="list">{[...data.orders].reverse().map((o: any) => (
          <li key={o.id}>
            <div className="row">
              <div>
                <h3>{o.lines.map((l: any) => `${l.quantity} × ${l.name}`).join(', ')}</h3>
                <p className="muted">{who(o)}, {when(o.createdAt)}</p>
                {o.discountArs > 0 && <p>Descuento: {money(o.discountArs)}</p>}
                <span className={`chip ${o.status}`}>{ORDER[o.status]}</span>
              </div>
              <Price value={o.totalArs} />
            </div>
            <div className="actions">
              {mine && o.status === 'pending' && <button className="danger" disabled={busy} onClick={() => cancel(`/orders/${o.id}/status`, orders.reload)}>Cancelar pedido</button>}
              {!mine && o.status === 'pending' && <button className="primary" disabled={busy} onClick={() => act(`/orders/${o.id}/status`, 'in_process', orders.reload)}>Empezar a prepararlo</button>}
              {!mine && o.status === 'in_process' && <button className="primary" disabled={busy} onClick={() => act(`/orders/${o.id}/status`, 'delivered', orders.reload)}>Marcar entregado</button>}
            </div>
          </li>
        ))}</ul>)}</Loaded>
    </>
  );
}
