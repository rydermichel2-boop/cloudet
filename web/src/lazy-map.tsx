import { lazy, Suspense } from 'react';
import type { MapProps } from './map.tsx';

const MapView = lazy(() => import('./map.tsx'));

export const LazyMap = (props: MapProps) => <Suspense fallback={<p className="empty">Cargando el mapa…</p>}><MapView {...props} /></Suspense>;
