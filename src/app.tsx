// Pantalla de la app vacía (I0): la versión, el almacenamiento permanente y la base.
// Responde "¿la app está bien instalada y guarda mis datos?" (skill interfaz-financiera, regla madre).
import { useEffect, useState } from 'preact/hooks';
import { vigilarActualizaciones } from './actualizacion.ts';
import { abrirBase, type EstadoBase } from './base.ts';
import { textos } from './textos.ts';

type EstadoAlmacenamiento = 'pidiendo' | 'si' | 'no' | 'no-disponible';

// Prueba del paso 9 de la etapa E (GH006): la regla 4 debe fallar aquí. Se revierte en el commit siguiente.
export const pruebaGh006 = 'innerHTML';

const leerVersion = () => document.querySelector('meta[name="version-app"]')?.getAttribute('content') ?? '';

// persist() se pide al primer uso (D-023); después solo se consulta.
async function pedirAlmacenamiento(): Promise<EstadoAlmacenamiento> {
  if (!navigator.storage?.persist) return 'no-disponible';
  if (await navigator.storage.persisted()) return 'si';
  return (await navigator.storage.persist()) ? 'si' : 'no';
}

const TEXTO_ALMACENAMIENTO: Record<EstadoAlmacenamiento, string> = {
  pidiendo: textos.almacenamientoPidiendo,
  si: textos.almacenamientoSi,
  no: textos.almacenamientoNo,
  'no-disponible': textos.almacenamientoNoDisponible,
};

function textoBase(estado: EstadoBase): string {
  switch (estado.tipo) {
    case 'abriendo':
      return textos.baseAbriendo;
    case 'otra-ventana':
      return textos.baseOtraVentana;
    case 'abierta':
      return textos.baseAbierta(estado.aperturas);
    case 'sin-candados':
      return textos.baseSinCandados;
    case 'error':
      return textos.baseError;
  }
}

export function App() {
  const [almacenamiento, setAlmacenamiento] = useState<EstadoAlmacenamiento>('pidiendo');
  const [base, setBase] = useState<EstadoBase>({ tipo: 'abriendo' });
  const [activar, setActivar] = useState<(() => void) | null>(null);

  useEffect(() => {
    pedirAlmacenamiento().then(setAlmacenamiento, () => setAlmacenamiento('no-disponible'));
    abrirBase(setBase);
    vigilarActualizaciones((nueva) => setActivar(() => nueva));
  }, []);

  return (
    <>
      <h1>{textos.titulo}</h1>
      {activar && (
        <div class="aviso" role="status">
          <p>{textos.nuevaVersion}</p>
          <button type="button" id="actualizar" onClick={activar}>{textos.actualizar}</button>
        </div>
      )}
      <dl class="estado">
        <div>
          <dt>{textos.version}</dt>
          <dd id="version">{leerVersion()}</dd>
        </div>
        <div>
          <dt>{textos.almacenamiento}</dt>
          <dd id="almacenamiento" data-estado={almacenamiento}>{TEXTO_ALMACENAMIENTO[almacenamiento]}</dd>
        </div>
        <div>
          <dt>{textos.base}</dt>
          <dd
            id="base"
            data-estado={base.tipo}
            data-aperturas={base.tipo === 'abierta' ? String(base.aperturas) : undefined}
            aria-live="polite"
          >
            {textoBase(base)}
          </dd>
        </div>
      </dl>
      <footer>
        <a href="/privacidad.html">{textos.privacidad}</a>
        <a href="/licencias.txt">{textos.licencias}</a>
      </footer>
    </>
  );
}
