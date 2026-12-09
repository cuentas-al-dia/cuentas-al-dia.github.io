// Worker de la base (D-023): API directa de SQLite, VFS opfs-sahpool y una sola instancia.
// El candado de Web Locks se toma aquí y no se suelta mientras el worker viva: una segunda ventana
// espera, y una recarga no choca con el worker anterior, que todavía tiene los archivos abiertos.
import init from '@sqlite.org/sqlite-wasm';
import type { MensajeBase } from '../mensajes-base.ts';

const CANDADO = 'finanzas-base';
const ESPERA_ANTES_DE_AVISAR_MS = 1500;

const avisar = (mensaje: MensajeBase) => postMessage(mensaje);

async function abrir(): Promise<void> {
  const sqlite3 = await init();
  // preserveOnInitFailure: si la inicialización falla, cierra los archivos sin borrar los datos.
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'finanzas', preserveOnInitFailure: true });
  const db = new pool.OpfsSAHPoolDb('/finanzas.sqlite3');
  const chequeo = db.selectValue('PRAGMA quick_check');
  if (chequeo !== 'ok') throw new Error(`quick_check: ${String(chequeo)}`);
  // Solo para I0: cuenta las aperturas, para mostrar que lo guardado sobrevive a recargar.
  db.exec('CREATE TABLE IF NOT EXISTS apertura (n INTEGER PRIMARY KEY)');
  db.exec('INSERT INTO apertura DEFAULT VALUES');
  avisar({ tipo: 'abierta', aperturas: Number(db.selectValue('SELECT count(*) FROM apertura')) });
}

async function arrancar(): Promise<void> {
  if (!navigator.locks) {
    avisar({ tipo: 'sin-candados' });
    return;
  }
  const aviso = setTimeout(() => avisar({ tipo: 'esperando' }), ESPERA_ANTES_DE_AVISAR_MS);
  await navigator.locks.request(CANDADO, async () => {
    clearTimeout(aviso);
    try {
      await abrir();
    } catch (error) {
      avisarError(error);
    }
    // El candado queda tomado mientras el worker viva, también si la base no abrió: si se soltara,
    // otra ventana intentaría abrir los archivos que este worker todavía tiene (revisión ED-9).
    await new Promise<never>(() => {});
  });
}

function avisarError(error: unknown): void {
  avisar({ tipo: 'error', detalle: error instanceof Error ? error.message : String(error) });
}

arrancar().catch(avisarError);
