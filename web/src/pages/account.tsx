import { api, setToken, type Me } from '../api.ts';
import { Empty, Field, Form, Loaded, useAction, useLoad, when } from '../ui.tsx';
import { Shop } from './search.tsx';

export function Account({ me, refresh, leave }: { me: Me; refresh: () => Promise<void>; leave: () => void }) {
  const favorites = useLoad('/favorites');
  const notifications = useLoad('/notifications');
  const { run, status } = useAction();
  return (
    <>
      <h1>Mi cuenta</h1>
      <p>{me.phone}, {me.email}</p>

      <h2>Avisos</h2>
      <Loaded state={notifications}>{(d) => (d.notifications.length === 0 ? <Empty>No tenés avisos.</Empty> :
        <ul className="list">{d.notifications.map((n: any) => <li key={n.id}>{n.text} <small className="muted">{when(n.createdAt)}</small></li>)}</ul>)}</Loaded>

      <h2>Favoritos</h2>
      <Loaded state={favorites}>{(d) => (d.favorites.length === 0 ? <Empty>Guardá comercios desde Buscar.</Empty> :
        <ul className="list">{d.favorites.map((f: any) => (
          <li key={f.slug}>
            <h3>{f.businessName}</h3>
            <p className="muted">{f.category}, {f.address}, {f.city}</p>
            <button className="link" onClick={() => run(async () => { await api.del(`/favorites/${f.slug}`); await favorites.reload(); })}>Quitar de favoritos</button>
            <details><summary>Reseñas y mensajes</summary><Shop slug={f.slug} /></details>
          </li>
        ))}</ul>)}</Loaded>

      {me.type === 'person' && (
        <section className="panel">
          <h2>¿Tenés un comercio?</h2>
          <p>Completá sus datos para publicar productos y turnos. Después no se puede volver a cuenta personal.</p>
          <Form submit="Pasar a cuenta de comercio" onSubmit={async (f) => { await api.post('/me/business', f); await refresh(); location.hash = '#/comercio'; }}>
            <Field label="Nombre del comercio" name="businessName" />
            <Field label="Rubro" name="category" />
            <Field label="Dirección" name="address" />
            <Field label="Ciudad" name="city" />
            <Field label="Enlace" name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" hint="Minúsculas, números y guiones. Por ejemplo: kiosco-ana." />
          </Form>
        </section>
      )}

      <p><button onClick={() => run(async () => { await api.post('/auth/logout'); setToken(null); leave(); })}>Cerrar sesión</button></p>
      {status}
    </>
  );
}
