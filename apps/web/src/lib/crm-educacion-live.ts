import { useEffect, useState } from 'react';

// Una sola conexión SSE por pestaña, compartida por todas las vistas abiertas del CRM.
const listeners = new Set<() => void>();
let source: EventSource | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!source) {
    source = new EventSource('/api/crm-educacion/events', { withCredentials: true });
    source.onmessage = () => listeners.forEach(notify => notify());
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      source?.close();
      source = undefined;
    }
  };
}

/**
 * Avisos en vivo de la API (cambios desde ONE, mali-whatsapp, Prospectia o Anura).
 * Devuelve un contador que sube como máximo una vez cada `minIntervalMs`; con la pestaña oculta espera a que vuelva.
 */
export function useLiveRefresh(minIntervalMs = 1000) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let timer: number | undefined;
    let pending = false;
    const fire = () => {
      timer = undefined;
      if (document.hidden) pending = true;
      else setTick(value => value + 1);
    };
    const unsubscribe = subscribe(() => { timer ??= window.setTimeout(fire, minIntervalMs); });
    const onVisible = () => {
      if (!document.hidden && pending) {
        pending = false;
        setTick(value => value + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [minIntervalMs]);
  return tick;
}
