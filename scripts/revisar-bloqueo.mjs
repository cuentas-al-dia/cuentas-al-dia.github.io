// Regla 2 de 03-herramientas.md §4 (revisión I0-2). Corre antes de cada npm ci: en el contenedor
// (servicio instalar) y, desde la etapa E, en la CI. min-release-age de npm no cubre npm ci.
// Cada entrada del archivo de bloqueo debe:
// - venir de https://registry.npmjs.org/, con la dirección exacta de su versión;
// - traer integrity sha512, igual a la que publica el registro;
// - tener 3 días o más desde su publicación en el registro (campo time).
// Sin dependencias. Necesita red. Uso: node scripts/revisar-bloqueo.mjs [package-lock.json]
import { readFileSync } from 'node:fs';

const REGISTRO = 'https://registry.npmjs.org/';
const DIA_MS = 24 * 60 * 60 * 1000;
const EDAD_MINIMA_DIAS = 3;

const ruta = process.argv[2] ?? 'package-lock.json';
const bloqueo = JSON.parse(readFileSync(ruta, 'utf8'));
const errores = [];
const porNombre = new Map();

if (bloqueo.lockfileVersion !== 3) errores.push(`lockfileVersion es ${bloqueo.lockfileVersion}, se espera 3`);

for (const [clave, e] of Object.entries(bloqueo.packages ?? {})) {
  if (clave === '') continue;
  if (e.link) { errores.push(`${clave}: es un enlace local`); continue; }
  if (typeof e.resolved !== 'string' || !e.resolved.startsWith(REGISTRO)) {
    errores.push(`${clave}: no viene de ${REGISTRO} (${e.resolved ?? 'sin resolved'})`);
    continue;
  }
  if (typeof e.integrity !== 'string' || !e.integrity.startsWith('sha512-')) {
    errores.push(`${clave}: no trae integrity sha512`);
    continue;
  }
  const corte = e.resolved.indexOf('/-/');
  const nombre = corte === -1 ? '' : e.resolved.slice(REGISTRO.length, corte);
  const esperado = `${REGISTRO}${nombre}/-/${nombre.split('/').pop()}-${e.version}.tgz`;
  if (!nombre || e.resolved !== esperado) {
    errores.push(`${clave}: la dirección no es la de ${nombre || '?'}@${e.version} en el registro`);
    continue;
  }
  const nombreDeClave = e.name ?? clave.slice(clave.lastIndexOf('node_modules/') + 'node_modules/'.length);
  if (nombreDeClave !== nombre) {
    errores.push(`${clave}: la entrada dice ${nombreDeClave}, pero la dirección es de ${nombre}`);
    continue;
  }
  if (!porNombre.has(nombre)) porNombre.set(nombre, []);
  porNombre.get(nombre).push({ clave, version: e.version, integrity: e.integrity });
}

let masNueva = Infinity;
for (const [nombre, versiones] of porNombre) {
  let doc;
  try {
    const respuesta = await fetch(REGISTRO + nombre.replace('/', '%2f'), {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(60_000),
    });
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    doc = await respuesta.json();
  } catch (error) {
    errores.push(`${nombre}: no se pudo consultar el registro (${error.message})`);
    continue;
  }
  for (const { clave, version, integrity } of versiones) {
    const publicada = Date.parse(doc.time?.[version] ?? '');
    if (Number.isNaN(publicada)) { errores.push(`${clave}: el registro no tiene fecha para ${version}`); continue; }
    const dias = (Date.now() - publicada) / DIA_MS;
    masNueva = Math.min(masNueva, dias);
    if (dias < EDAD_MINIMA_DIAS) errores.push(`${clave}: ${nombre}@${version} tiene ${dias.toFixed(1)} días; el mínimo es ${EDAD_MINIMA_DIAS}`);
    const delRegistro = doc.versions?.[version]?.dist?.integrity;
    if (delRegistro !== integrity) errores.push(`${clave}: la integrity no coincide con la del registro`);
  }
}

const total = [...porNombre.values()].reduce((n, v) => n + v.length, 0);
if (errores.length) {
  console.error(`Archivo de bloqueo rechazado (${errores.length}):\n- ${errores.join('\n- ')}`);
  process.exit(1);
}
const resumen = total ? `; la más nueva tiene ${masNueva.toFixed(1)} días` : '';
console.log(`Archivo de bloqueo aceptado: ${total} entradas del registro, con integrity y 3 días o más${resumen}.`);
