import { useState } from 'react';
import { api } from '../api.ts';
import { Empty, Field, Form, Loaded, money, Price, useAction, useLoad, when } from '../ui.tsx';

const TABS = { comercios: 'Comercios', destacados: 'Destacados', reportes: 'Reportes' };
const PLAN: Record<string, string> = { free: 'Gratis', starter: 'Starter', premium: 'Premium' };

/** Panel del dueño de la app. El permiso lo controla la API en cada pedido. */
export function Admin({ tab }: { tab: string }) {
  const current = tab in TABS ? tab : 'comercios';
  return (
    <>
      <h1>Administración</h1>
      <nav className="tabs">{Object.entries(TABS).map(([key, label]) =>
        <a key={key} href={`#/admin/${key}`} aria-current={key === current ? 'page' : undefined}>{label}</a>)}</nav>
      {current === 'comercios' && <Businesses />}
      {current === 'destacados' && <PendingFeatured />}
      {current === 'reportes' && <Reports />}
    </>
  );
}

function Businesses() {
  const state = useLoad('/admin/businesses');
  const [filter, setFilter] = useState('');
  const matches = (b: any) => `${b.businessName} ${b.slug} ${b.phone}`.toLowerCase().includes(filter.trim().toLowerCase());
  return (
    <Loaded state={state}>{(data) => <>
      <label className="field"><span>Filtrar por nombre, enlace o teléfono</span><input value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
      {data.businesses.filter(matches).length === 0 && <Empty>No hay comercios para mostrar.</Empty>}
      <ul className="list">{data.businesses.filter(matches).map((b: any) => (
        <li key={b.slug}>
          <h3><a href={`#/local/${b.slug}`}>{b.businessName}</a></h3>
          <p className="muted">{b.city}, {b.phone}</p>
          <p>Plan {PLAN[b.plan]}{b.plan !== 'free' && b.paidUntil && `, pagado hasta ${when(b.paidUntil)}`}</p>
          <details>
            <summary>Registrar un pago de plan</summary>
            <Form submit="Activar plan" done="Plan activado." onSubmit={async (f) => {
              if (!confirm(`¿Activar ${PLAN[f.plan]} para ${b.businessName}?`)) throw new Error('No se hizo ningún cambio.');
              await api.patch(`/admin/plans/${b.slug}`, { plan: f.plan, paidUntil: `${f.date}T23:59:00-03:00` });
              await state.reload();
            }}>
              <label className="field"><span>Plan</span>
                <select name="plan" defaultValue={b.plan === 'premium' ? 'premium' : 'starter'}>
                  <option value="starter">Starter, $15.000</option><option value="premium">Premium, $30.000</option>
                </select>
              </label>
              <Field label="Pagado hasta" name="date" type="date" />
            </Form>
          </details>
          {b.plan === 'premium' && (
            <details>
              <summary>Vendedores por sucursal: {b.sellerLimit}</summary>
              <Form submit="Guardar tope" done="Tope guardado." onSubmit={async (f) => {
                await api.patch(`/admin/businesses/${b.slug}`, { sellerLimit: Number(f.sellerLimit) });
                await state.reload();
              }}>
                <Field label="Tope (5 a 1000)" name="sellerLimit" type="number" min={5} max={1000} defaultValue={b.sellerLimit} />
              </Form>
            </details>
          )}
        </li>
      ))}</ul>
    </>}</Loaded>
  );
}

function PendingFeatured() {
  const state = useLoad('/admin/featured');
  const { busy, run, status } = useAction();
  const resolve = (f: any, next: 'active' | 'rejected') => {
    const question = next === 'active' ? `¿Confirmás que ${f.businessName} pagó ${money(f.totalArs)}?` : '¿Rechazar este pedido?';
    if (confirm(question)) void run(async () => {
      try { await api.patch(`/admin/featured/${f.id}`, { status: next }); } finally { await state.reload(); }
    }, next === 'active' ? 'Destacado activado.' : 'Pedido rechazado.');
  };
  return (
    <>
      {status}
      <Loaded state={state}>{(data) => (data.featured.length === 0 ? <Empty>No hay destacados esperando confirmación.</Empty> :
        <ul className="list">{data.featured.map((f: any) => (
          <li key={f.id}>
            <div className="row">
              <div>
                <h3>{f.businessName}</h3>
                <p>{f.itemName ?? 'Todo el comercio'}, {f.days} {f.days === 1 ? 'día' : 'días'}{f.branchName && `, ${f.branchName}`}</p>
              </div>
              <Price value={f.totalArs} />
            </div>
            <div className="actions">
              <button className="primary" disabled={busy} onClick={() => resolve(f, 'active')}>Confirmar pago y activar</button>
              <button className="danger" disabled={busy} onClick={() => resolve(f, 'rejected')}>Rechazar</button>
            </div>
          </li>
        ))}</ul>)}</Loaded>
    </>
  );
}

function Reports() {
  const state = useLoad('/admin/reports');
  const name = (a: any) => (a.businessName ? `${a.businessName} (${a.phone})` : a.phone);
  return (
    <Loaded state={state}>{(data) => (data.reports.length === 0 ? <Empty>No hay reportes.</Empty> :
      <ul className="list">{data.reports.map((r: any) => (
        <li key={r.id}>
          <h3>{name(r.reported)}</h3>
          <p>{r.reason}</p>
          <p className="muted">Lo reportó {name(r.reporter)}, {when(r.createdAt)}</p>
        </li>
      ))}</ul>)}</Loaded>
  );
}
