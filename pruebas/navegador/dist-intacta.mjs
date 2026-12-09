// Preparación global de Playwright (revisión ED-4): guarda la huella de cada archivo de dist antes
// de las pruebas y devuelve el cierre global, que falla si al final algo cambió, falta o sobra.
// Algunas pruebas escriben en dist y lo restauran; si el proceso muere antes, lo servido dejaría de
// ser exactamente lo compilado y revisado.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));

// Ruta relativa → SHA-256. Un enlace cuenta como archivo distinto, con su destino como contenido.
export function huellas(carpeta) {
  const mapa = new Map();
  for (const e of readdirSync(carpeta, { recursive: true, withFileTypes: true })) {
    if (e.isDirectory()) continue;
    const archivo = join(e.parentPath, e.name);
    const contenido = e.isFile() ? readFileSync(archivo) : `no es un archivo: ${e.isSymbolicLink() ? 'enlace' : 'otro'}`;
    mapa.set(relative(carpeta, archivo).replace(/\\/g, '/'), createHash('sha256').update(contenido).digest('hex'));
  }
  return mapa;
}

export function diferencias(antes, despues) {
  const errores = [];
  for (const [ruta, h] of antes) {
    if (!despues.has(ruta)) errores.push(`falta ${ruta}`);
    else if (despues.get(ruta) !== h) errores.push(`cambió ${ruta}`);
  }
  for (const ruta of despues.keys()) if (!antes.has(ruta)) errores.push(`sobra ${ruta}`);
  return errores;
}

export default function prepararGlobal() {
  const antes = huellas(DIST);
  if (!antes.size) throw new Error('dist está vacía: primero va compilar');
  return () => {
    const errores = diferencias(antes, huellas(DIST));
    if (errores.length) throw new Error(`Las pruebas dejaron dist distinta de lo compilado (${errores.length}):\n- ${errores.join('\n- ')}`);
  };
}
