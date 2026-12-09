// Abre la base en su worker (D-023). El candado de Web Locks lo toma el propio worker, así que una
// sola ventana abre la base, y una recarga no choca con el worker de la página anterior.
import { direccionDeScript } from './confianza.ts';
import { esMensajeBase } from './mensajes-base.ts';

export type EstadoBase =
  | { tipo: 'abriendo' }
  | { tipo: 'otra-ventana' }
  | { tipo: 'abierta'; aperturas: number }
  | { tipo: 'sin-candados' }
  | { tipo: 'error' };

export function abrirBase(avisar: (estado: EstadoBase) => void): void {
  let worker: Worker;
  try {
    worker = new Worker(direccionDeScript(__RUTA_WORKER__), { type: 'module', name: 'sqlite' });
  } catch (error) {
    console.error('No se pudo crear el worker de la base:', error);
    avisar({ tipo: 'error' });
    return;
  }
  worker.addEventListener('message', (evento) => {
    const dato: unknown = evento.data;
    if (!esMensajeBase(dato)) {
      avisar({ tipo: 'error' });
      return;
    }
    switch (dato.tipo) {
      case 'esperando':
        avisar({ tipo: 'otra-ventana' });
        break;
      case 'abierta':
        avisar({ tipo: 'abierta', aperturas: dato.aperturas });
        break;
      case 'sin-candados':
        avisar({ tipo: 'sin-candados' });
        break;
      case 'error':
        console.error('La base no abrió:', dato.detalle);
        avisar({ tipo: 'error' });
        break;
    }
  });
  worker.addEventListener('error', () => avisar({ tipo: 'error' }));
}
