// Registra el service worker y avisa cuando hay una versión nueva (01-arquitectura.md §3).
// La versión nueva espera hasta que la persona toca "Actualizar": no hay skipWaiting() automático.
import { direccionDeScript } from './confianza.ts';

export function vigilarActualizaciones(hayNueva: (activar: () => void) => void): void {
  if (!('serviceWorker' in navigator)) return;
  const contenedor = navigator.serviceWorker;
  let recargando = false;
  contenedor.addEventListener('controllerchange', () => {
    if (recargando) return;
    recargando = true;
    location.reload();
  });
  const ofrecer = (nuevo: ServiceWorker) => hayNueva(() => nuevo.postMessage({ tipo: 'activar' }));
  contenedor
    .register(direccionDeScript('/sw.js'), { scope: '/', updateViaCache: 'none' })
    .then((registro) => {
      if (registro.waiting && contenedor.controller) ofrecer(registro.waiting);
      registro.addEventListener('updatefound', () => {
        const nuevo = registro.installing;
        if (!nuevo) return;
        nuevo.addEventListener('statechange', () => {
          if (nuevo.state === 'installed' && contenedor.controller) ofrecer(nuevo);
        });
      });
    })
    .catch((error: unknown) => console.error('No se pudo registrar el service worker:', error));
}
