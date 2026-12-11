import { useEffect, useRef } from 'react';
import { openLiveStream } from '../services/api';

// Se suscribe a los eventos en vivo de la API (SSE) mientras el componente está montado.
// Si la conexión SSE no está disponible (por ejemplo, detrás de un túnel que no la
// soporta), llama a `poll` cada pocos segundos para refrescar los datos igual.
export function useLiveStream(handlers, { pollMs = 5000 } = {}) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const types = ['dispositivo', 'acceso', 'comando', 'reserva'];
    let abierto = false;
    const proxy = Object.fromEntries(
      types.map((t) => [
        t,
        (data) => {
          abierto = true;
          ref.current[t]?.(data);
        },
      ])
    );
    proxy.hola = () => {
      abierto = true;
    };
    const close = openLiveStream(proxy);
    const timer = setInterval(() => {
      if (!abierto) ref.current.poll?.();
    }, pollMs);
    return () => {
      clearInterval(timer);
      close();
    };
  }, [pollMs]);
}
