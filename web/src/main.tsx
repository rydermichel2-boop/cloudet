import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '@fontsource/bricolage-grotesque/700.css';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, hasToken, session, type Me } from './api.ts';
import { Account } from './pages/account.tsx';
import { Admin } from './pages/admin.tsx';
import { Activity } from './pages/activity.tsx';
import { Auth } from './pages/auth.tsx';
import { Business } from './pages/business.tsx';
import { Messages } from './pages/messages.tsx';
import { Search, type LastSearch } from './pages/search.tsx';
import { Shop } from './pages/shop.tsx';
import type { Cart } from './items.tsx';
import './styles.css';

const useRoute = () => {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => { setHash(location.hash); scrollTo(0, 0); };
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  return hash.replace(/^#\//, '').split('/');
};

function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(hasToken());
  const [error, setError] = useState('');
  const [page = '', param = ''] = useRoute();
  const [cart, setCart] = useState<Cart | null>(null);
  const [last, setLast] = useState<LastSearch>({ q: '', city: '', results: null });

  const leave = useCallback(() => {
    setMe(null); setCart(null); setLast({ q: '', city: '', results: null }); location.hash = '';
  }, []);
  const refresh = useCallback(async () => {
    try { setMe(await api.get<Me>('/me')); setError(''); }
    catch (e) { if (hasToken()) setError((e as Error).message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { session.expired = leave; if (hasToken()) void refresh(); }, [leave, refresh]);

  if (loading) return <p className="empty">Cargando…</p>;
  if (error && !me) return <main><p className="error" role="alert">{error}</p><button onClick={refresh}>Reintentar</button></main>;
  if (!me) return <Auth onDone={refresh} />;

  const links = [['', 'Buscar'], ['actividad', 'Mi actividad'], ['mensajes', 'Mensajes'],
    ...(me.business ? [['recibidos', 'Recibidos'], ['comercio', 'Mi comercio']] : []), ['cuenta', 'Mi cuenta'], ...(me.isAdmin ? [['admin', 'Administración']] : [])];
  return (
    <>
      <header className="top">
        <a className="brand" href="#/">tousapp</a>
        <nav>{links.map(([to, label]) => <a key={to} href={`#/${to}`} aria-current={page === to ? 'page' : undefined}>{label}</a>)}</nav>
      </header>
      <main>
        {page === 'actividad' ? <Activity key="mine" mine />
          : page === 'recibidos' && me.business ? <Activity key="shop" mine={false} />
          : page === 'mensajes' ? <Messages me={me} withId={param} />
          : page === 'comercio' ? <Business me={me} tab={param} />
          : page === 'cuenta' ? <Account me={me} refresh={refresh} leave={leave} />
          : page === 'admin' && me.isAdmin ? <Admin tab={param} />
          : page === 'local' && param ? <Shop key={param} slug={param} cart={cart} setCart={setCart} />
          : <Search cart={cart} setCart={setCart} last={last} setLast={setLast} />}
      </main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
