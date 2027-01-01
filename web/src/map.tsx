// Se carga recién cuando hace falta (ver lazy-map.tsx): MapLibre pesa bastante.
import { LngLatBounds, MapLibreMap, Marker, NavigationControl, Popup, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import type { Location } from '../../shared/domain/geo.ts';

setWorkerUrl(workerUrl);

// Mapas públicos de OpenStreetMap. Antes de publicar, leé en el README las condiciones de uso.
// Si se cambia el proveedor, actualizar también la Content-Security-Policy de deploy/Caddyfile.
const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">colaboradores de OpenStreetMap</a>',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};
const TEXTS = {
  'Map.Title': 'Mapa', 'Marker.Title': 'Lugar', 'Popup.Close': 'Cerrar',
  'NavigationControl.ZoomIn': 'Acercar', 'NavigationControl.ZoomOut': 'Alejar',
};

export interface Pin extends Location { key: string; title: string; detail?: string; href?: string; me?: boolean }
export interface MapProps {
  pins: Pin[];
  /** Al cambiar, el mapa vuelve a encuadrar los puntos. */
  fit: string;
  /** Si está, se puede marcar un lugar tocando el mapa. */
  onPick?: (location: Location) => void;
}

const round = (value: number) => Math.round(value * 1e6) / 1e6;

function popup({ title, detail, href }: Pin) {
  // Los textos son de los comercios: se insertan como texto, nunca como HTML.
  const box = document.createElement('div');
  const name = box.appendChild(document.createElement(href ? 'a' : 'strong'));
  name.textContent = title;
  if (href) name.setAttribute('href', href);
  if (detail) box.appendChild(document.createElement('div')).textContent = detail;
  return new Popup({ offset: 30 }).setDOMContent(box);
}

export default function MapView({ pins, fit, onPick }: MapProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const pick = useRef(onPick);
  const latest = useRef(pins);
  pick.current = onPick;
  latest.current = pins;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let created: MapLibreMap;
    try {
      created = new MapLibreMap({ container: box.current!, style: STYLE, center: [-64, -38], zoom: 3, locale: TEXTS, attributionControl: { compact: false } });
    } catch {
      setFailed(true);
      return;
    }
    created.addControl(new NavigationControl({ showCompass: false }));
    created.on('click', (event) => {
      const { lat, lng } = event.lngLat.wrap();
      pick.current?.({ latitude: round(lat), longitude: round(lng) });
    });
    map.current = created;
    return () => { created.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const target = map.current;
    if (!target) return;
    const markers = pins.map((pin) => {
      // Tu posición es un punto chico que no tapa ni intercepta a los locales que tengas al lado.
      const element = pin.me ? Object.assign(document.createElement('div'), { className: 'map-me' }) : undefined;
      const marker = new Marker(element ? { element } : { color: '#0e5e50' }).setLngLat([pin.longitude, pin.latitude]);
      if (!onPick && !pin.me) marker.setPopup(popup(pin));
      marker.addTo(target);
      marker.getElement().setAttribute('aria-label', pin.title);
      return marker;
    });
    return () => markers.forEach((m) => m.remove());
  }, [pins, Boolean(onPick)]);

  useEffect(() => {
    const points = latest.current;
    if (!map.current || points.length === 0) return;
    if (points.length === 1) map.current.jumpTo({ center: [points[0].longitude, points[0].latitude], zoom: 15 });
    else {
      const bounds = new LngLatBounds();
      for (const p of points) bounds.extend([p.longitude, p.latitude]);
      map.current.fitBounds(bounds, { padding: 50, maxZoom: 15, animate: false });
    }
  }, [fit]);

  if (failed) return <p className="error" role="alert">Este dispositivo no puede mostrar el mapa.</p>;
  return (
    <>
      <div className="map" ref={box} />
      {onPick && (
        <button type="button" onClick={() => {
          const { lat, lng } = map.current!.getCenter().wrap();
          onPick({ latitude: round(lat), longitude: round(lng) });
        }}>Marcar el centro del mapa</button>
      )}
    </>
  );
}
