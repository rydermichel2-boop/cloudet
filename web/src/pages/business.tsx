import { useState } from 'react';
import { quoteFeatured } from '../../../shared/domain/pricing.ts';
import { api, type Me } from '../api.ts';
import { LocationTab } from './location.tsx';
import { Empty, Field, Form, Loaded, money, Price, toIso, useAction, useLoad, when } from '../ui.tsx';

const TABS = { catalogo: 'Catálogo', cupones: 'Cupones', destacados: 'Destacados', ubicacion: 'Ubicación', equipo: 'Equipo y sucursales', plan: 'Plan' };
const PLAN: Record<string, string> = { free: 'Gratis', starter: 'Starter', premium: 'Premium' };
const FEATURED: Record<string, string> = { pending: 'Esperando confirmación del pago', active: 'Activo', expired: 'Vencido', cancelled: 'Cancelado', rejected: 'Rechazado' };

export function Business({ me, tab }: { me: Me; tab: string }) {
  if (!me.business) return <Empty>Pasá tu cuenta a comercio desde Mi cuenta.</Empty>;
  const current = tab in TABS ? tab : 'catalogo';
  return (
    <>
      <h1>{me.business.businessName}</h1>
      <p><a href={`#/local/${me.business.slug}`}>Ver cómo lo ven tus clientes</a></p>
      <nav className="tabs">{Object.entries(TABS).map(([key, label]) =>
        <a key={key} href={`#/comercio/${key}`} aria-current={key === current ? 'page' : undefined}>{label}</a>)}</nav>
      {current === 'catalogo' && <Catalog />}
      {current === 'cupones' && <Coupons />}
      {current === 'destacados' && <Featured />}
      {current === 'ubicacion' && <LocationTab />}
      {current === 'equipo' && <Team />}
      {current === 'plan' && <Plan />}
    </>
  );
}

function ItemFields({ item }: { item?: any }) {
  return <>
    {item
      ? <input type="hidden" name="kind" value={item.kind} />
      : <label className="field"><span>Tipo</span><select name="kind"><option value="product">Producto</option><option value="service">Servicio con turno</option></select></label>}
    <Field label="Nombre" name="name" defaultValue={item?.name} />
    <Field label="Descripción (opcional)" name="description" required={false} defaultValue={item?.description} />
    <Field label="Precio en pesos" name="priceArs" type="number" min={1} step={1} defaultValue={item?.priceArs} />
  </>;
}

function Catalog() {
  const catalog = useLoad('/me/items');
  const { run, status } = useAction();
  const body = (f: Record<string, string>) => ({ ...f, priceArs: Number(f.priceArs) });
  return (
    <Loaded state={catalog}>{(data) => <>
      <p>Productos: {data.products.used}{data.products.max !== null && ` de ${data.products.max}`}. Servicios: {data.services.used}.</p>
      <details className="panel">
        <summary>Agregar producto o servicio</summary>
        <Form submit="Agregar" reset onSubmit={async (f) => { await api.post('/me/items', body(f)); await catalog.reload(); }}><ItemFields /></Form>
      </details>
      {status}
      {data.items.length === 0 && <Empty>Cargá tu primer producto para aparecer en las búsquedas.</Empty>}
      <ul className="list">{data.items.map((i: any) => (
        <li key={i.id}>
          <div className="row">
            <div><h3>{i.name}</h3><p className="muted">{i.kind === 'product' ? 'Producto' : 'Servicio'}{i.description && `. ${i.description}`}</p></div>
            <Price value={i.priceArs} />
          </div>
          <details>
            <summary>Editar</summary>
            <Form submit="Guardar cambios" done="Cambios guardados." onSubmit={async (f) => { await api.put(`/me/items/${i.id}`, body(f)); await catalog.reload(); }}><ItemFields item={i} /></Form>
            <button className="danger" onClick={() => {
              if (confirm(`¿Eliminar ${i.name}?`)) void run(async () => { await api.del(`/me/items/${i.id}`); await catalog.reload(); });
            }}>Eliminar</button>
          </details>
        </li>
      ))}</ul>
    </>}</Loaded>
  );
}

function Coupons() {
  const coupons = useLoad('/me/coupons');
  const catalog = useLoad('/me/items');
  const { run, status } = useAction();
  const names = new Map<string, string>(catalog.data?.items.map((i: any) => [i.id, i.name]));
  return (
    <>
      <Loaded state={catalog}>{(data) => (data.items.length === 0 ? <Empty>Primero cargá algo en tu catálogo.</Empty> :
        <Form className="panel" submit="Crear cupón" reset onSubmit={async (f, form) => {
          const itemIds = new FormData(form).getAll('itemIds');
          await api.post('/me/coupons', { percent: Number(f.percent), expiresAt: toIso(f.expiresAt), itemIds });
          await coupons.reload();
        }}>
          <Field label="Descuento (%)" name="percent" type="number" min={1} max={100} />
          <Field label="Vence" name="expiresAt" type="datetime-local" />
          <fieldset><legend>Vale para</legend>
            {data.items.map((i: any) => <label className="check" key={i.id}><input type="checkbox" name="itemIds" value={i.id} /> {i.name}</label>)}
          </fieldset>
        </Form>)}</Loaded>
      {status}
      <Loaded state={coupons}>{(d) => (d.coupons.length === 0 ? <Empty>No tenés cupones.</Empty> :
        <ul className="list">{d.coupons.map((c: any) => (
          <li key={c.id}>
            <h3><code>{c.code}</code> {c.percent}% de descuento</h3>
            <p className="muted">Vence {when(c.expiresAt)}. {[...c.productIds, ...c.serviceIds].map((id: string) => names.get(id)).filter(Boolean).join(', ')}</p>
            <button className="danger" onClick={() => run(async () => { await api.del(`/me/coupons/${c.id}`); await coupons.reload(); })}>Eliminar cupón</button>
          </li>
        ))}</ul>)}</Loaded>
    </>
  );
}

function Featured() {
  const featured = useLoad('/me/featured');
  const catalog = useLoad('/me/items');
  const branches = useLoad('/me/branches');
  const [days, setDays] = useState(7);
  const { run, status } = useAction();
  const valid = Number.isInteger(days) && days >= 1 && days <= 45;
  return (
    <>
      <Form className="panel" submit="Pedir destacado" done="Pedido enviado. Se activa cuando se confirme el pago." onSubmit={async (f) => {
        await api.post('/me/featured', { days, itemId: f.itemId || null, branchId: f.branchId || null });
        await featured.reload();
      }}>
        <Field label="Días (1 a 45)" name="days" type="number" min={1} max={45} value={days || ''} onChange={(e) => setDays(Number(e.target.value))} />
        {valid && <p><strong>Total: {money(quoteFeatured(days, new Date()).totalArs)}</strong>. Desde 7 días hay 10% de descuento.</p>}
        <label className="field"><span>Qué destacar</span>
          <select name="itemId"><option value="">Todo el comercio</option>{catalog.data?.items.map((i: any) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        </label>
        {!!branches.data?.branches.length && (
          <label className="field"><span>Sucursal</span>
            <select name="branchId"><option value="">Todas</option>{branches.data.branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          </label>
        )}
      </Form>
      {status}
      <Loaded state={featured}>{(d) => (d.featured.length === 0 ? <Empty>Todavía no pediste destacados.</Empty> :
        <ul className="list">{d.featured.map((f: any) => (
          <li key={f.id}>
            <div className="row">
              <div><h3>{f.days} {f.days === 1 ? 'día' : 'días'}</h3><p className="muted">{FEATURED[f.status]}{f.status === 'active' && `, hasta ${when(f.endsAt)}`}</p></div>
              <Price value={f.totalArs} />
            </div>
            {f.status === 'pending' && <button className="danger" onClick={() => run(async () => { await api.del(`/me/featured/${f.id}`); await featured.reload(); })}>Cancelar pedido</button>}
          </li>
        ))}</ul>)}</Loaded>
    </>
  );
}

function Team() {
  const plan = useLoad('/me/plan');
  return <Loaded state={plan}>{(p) => (p.plan === 'premium' ? <Premium /> :
    <Empty>Los vendedores, los turnos por empleado y las sucursales son del plan Premium.</Empty>)}</Loaded>;
}

function Premium() {
  const staff = useLoad('/me/staff');
  const branches = useLoad('/me/branches');
  const { run, status } = useAction();
  const list: any[] = branches.data?.branches ?? [];
  const branchName = (id: string | null) => list.find((b) => b.id === id)?.name ?? 'Casa central';
  return (
    <>
      {status}
      <h2>Vendedores</h2>
      <Loaded state={staff}>{(d) => <ul className="list">{d.staff.map((m: any) => (
        <li className="row" key={m.id}>
          <span>{m.name}, {branchName(m.branchId)}</span>
          <button className="danger" onClick={() => run(async () => { await api.del(`/me/staff/${m.id}`); await staff.reload(); })}>Quitar</button>
        </li>
      ))}</ul>}</Loaded>
      <Form submit="Agregar vendedor" reset onSubmit={async (f) => { await api.post('/me/staff', f); await staff.reload(); }}>
        <Field label="Nombre" name="name" maxLength={80} />
        <label className="field"><span>Sucursal</span>
          <select name="branchId"><option value="">Casa central</option>{list.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        </label>
      </Form>
      <h2>Sucursales</h2>
      <ul className="list">{list.map((b) => (
        <li className="row" key={b.id}>
          <span>{b.name}: {b.address}, {b.city}</span>
          <button className="danger" onClick={() => run(async () => { await api.del(`/me/branches/${b.id}`); await branches.reload(); })}>Quitar</button>
        </li>
      ))}</ul>
      <Form submit="Agregar sucursal" reset onSubmit={async (f) => { await api.post('/me/branches', f); await branches.reload(); }}>
        <Field label="Nombre" name="name" />
        <Field label="Dirección" name="address" />
        <Field label="Ciudad" name="city" />
      </Form>
    </>
  );
}

function Plan() {
  const plan = useLoad('/me/plan');
  const { run, status } = useAction();
  const downgrade = (target: string) => {
    const warning = target === 'free'
      ? 'Al pasar a Gratis tenés 24 horas para descargar el respaldo. Después quedan 30 productos elegidos al azar y se cancelan los turnos sobrantes. ¿Continuar?'
      : 'Vas a perder los beneficios de Premium. ¿Continuar?';
    if (confirm(warning)) void run(async () => { await api.post('/me/plan/downgrade', { plan: target }); await plan.reload(); }, 'Plan cambiado.');
  };
  return (
    <Loaded state={plan}>{(p) => <>
      <h2>Tenés el plan {PLAN[p.plan]}</h2>
      <p>{p.monthlyArs ? `${money(p.monthlyArs)} por mes.` : 'Sin costo: 30 productos y 15 turnos por mes.'}</p>
      {p.paidUntil && p.plan !== 'free' && <p>Pagado hasta {when(p.paidUntil)}.</p>}
      {p.exportUntil && <p className="error">Descargá tus productos antes del {when(p.exportUntil)}.</p>}
      <div className="actions">
        <button onClick={() => run(() => api.download('/me/products.csv', 'productos.csv'))}>Descargar productos (CSV)</button>
        {p.plan === 'premium' && <button className="danger" onClick={() => downgrade('starter')}>Bajar a Starter</button>}
        {p.plan !== 'free' && <button className="danger" onClick={() => downgrade('free')}>Bajar a Gratis</button>}
      </div>
      {p.plan !== 'premium' && <p className="muted">Starter cuesta $15.000 y Premium $30.000 por mes. Por ahora la suba la activa el equipo de tousapp después del pago.</p>}
      {status}
    </>}</Loaded>
  );
}
