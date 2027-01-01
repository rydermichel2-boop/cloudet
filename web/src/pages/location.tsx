import { useState } from 'react';
import type { Location } from '../../../shared/domain/geo.ts';
import { api, type Me } from '../api.ts';
import { LazyMap } from '../lazy-map.tsx';
import { currentPosition } from '../position.ts';
import { Loaded, useAction, useLoad } from '../ui.tsx';

interface Spot { id: string; label: string; path: string; latitude?: number | null; longitude?: number | null }

export function LocationTab() {
  const me = useLoad<Me>('/me');
  const branches = useLoad<{ branches: any[] }>('/me/branches');
  return (
    <Loaded state={me}>{({ business }) => <Loaded state={branches}>{(data) => {
      const spots: Spot[] = [
        { ...business!, id: '', label: `Casa central: ${business!.address}, ${business!.city}`, path: '/me/location' },
        ...data.branches.map((b) => ({ ...b, label: `${b.name}: ${b.address}, ${b.city}`, path: `/me/branches/${b.id}` })),
      ];
      return <Picker spots={spots} reload={() => Promise.all([me.reload(), branches.reload()])} />;
    }}</Loaded>}</Loaded>
  );
}

function Picker({ spots, reload }: { spots: Spot[]; reload: () => Promise<unknown> }) {
  const [id, setId] = useState('');
  const [picked, setPicked] = useState<Location | null>(null);
  const [found, setFound] = useState(0);
  const { busy, run, status } = useAction();
  const spot = spots.find((s) => s.id === id) ?? spots[0];
  const saved = spot.latitude != null && spot.longitude != null ? { latitude: spot.latitude, longitude: spot.longitude } : null;
  const shown = picked ?? saved;

  const save = (location: Location | { latitude: null; longitude: null }, done: string) => run(async () => {
    await api.put(spot.path, location);
    setPicked(null);
    await reload();
  }, done);

  return (
    <>
      <p>Tocá el mapa donde está tu local y guardá. Los clientes lo ven cuando buscan algo que ofrecés.</p>
      {spots.length > 1 && <p className="muted">Las sucursales aparecen en las búsquedas solo mientras tengas el plan Premium.</p>}
      {spots.length > 1 && (
        <label className="field"><span>Qué local</span>
          <select value={id} onChange={(e) => { setId(e.target.value); setPicked(null); }}>
            {spots.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
      )}
      <p className="muted">{spots.length === 1 && `${spot.label}. `}{picked ? 'Falta guardar el punto nuevo.' : saved ? 'Ya está en el mapa.' : 'Todavía no está en el mapa.'}</p>
      <LazyMap fit={`${id}:${found}:${saved ? 'saved' : ''}`} onPick={setPicked}
        pins={shown ? [{ ...shown, key: 'spot', title: 'Ubicación de tu local' }] : []} />
      <div className="actions">
        <button className="primary" disabled={busy || !picked} onClick={() => save(picked!, 'Ubicación guardada.')}>Guardar ubicación</button>
        <button disabled={busy} onClick={() => run(async () => { setPicked(await currentPosition()); setFound((n) => n + 1); })}>Estoy en el local: usar mi ubicación</button>
        {saved && <button className="danger" disabled={busy} onClick={() => {
          if (confirm('¿Quitar este local del mapa?')) void save({ latitude: null, longitude: null }, 'Ya no aparece en el mapa.');
        }}>Quitar del mapa</button>}
      </div>
      {status}
    </>
  );
}
