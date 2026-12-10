import { useEffect, useState } from 'react';
import { subscribeLiveLocationsForTrips, subscribeTodayLiveLocations } from '../firebase/trips';

/**
 * Ubicaciones en vivo ({ [tripId]: liveLocation }) para las pantallas de administración.
 *
 * Si se pasan `tripIds` (los recorridos en curso), se escucha el espejo de CADA recorrido
 * por su id: es lo más confiable (no depende de índices, del campo `date` ni de permisos
 * de listado). Sin ids se usa la consulta de hoy.
 *
 * Solo escucha mientras la pestaña está a la vista: si está oculta, se pausa
 * (cada actualización cuenta como una lectura de Firestore).
 */
export default function useLiveLocations(tripIds) {
  const [map, setMap] = useState({});
  const [visible, setVisible] = useState(typeof document === 'undefined' ? true : !document.hidden);

  useEffect(() => {
    const onVis = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const idsKey = Array.isArray(tripIds) ? [...tripIds].sort().join(',') : null;

  useEffect(() => {
    if (!visible) return undefined;
    if (idsKey === null) return subscribeTodayLiveLocations(setMap);
    return subscribeLiveLocationsForTrips(idsKey ? idsKey.split(',') : [], setMap);
  }, [visible, idsKey]);

  return map;
}

/** Superpone la ubicación en vivo en cada recorrido (la ubicación ya no se guarda en trips). */
export const withLive = (trips, map) => trips.map((t) => (map[t.id] ? { ...t, liveLocation: map[t.id] } : t));
