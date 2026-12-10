// Regla 2 de 03-herramientas.md §4 (revisión I0-2). Corre antes de cada npm ci: en el contenedor
// (servicio instalar), en la construcción de la imagen y en la CI. min-release-age de npm no cubre
// npm ci. Cada entrada del archivo de bloqueo debe:
// - venir de https://registry.npmjs.org/, con la dirección exacta de su versión;
// - traer integrity sha512, igual a la que publica el registro;
// - tener 3 días o más desde su publicación en el registro (campo time), salvo una excepción
//   vigente de seguridad/excepciones-edad.json (revisión I0-11), que solo quita la edad. La
//   revisión de cada excepción es un ID de "revisiones" en seguridad/revisiones.json (EE-5).
// Sin dependencias, ni siquiera de scripts/listas.mjs: la imagen copia este archivo solo. Necesita red.
// Uso: node scripts/revisar-bloqueo.mjs [package-lock.json] [seguridad/excepciones-edad.json]
//   Si el archivo de excepciones no existe (en la construcción de la imagen), no hay excepciones.
import { existsSync, readFileSync } from 'node:fs';

const REGISTRO = 'https://registry.npmjs.org/';
const REVISIONES = 'seguridad/revisiones.json';
const DIA_MS = 24 * 60 * 60 * 1000;
const EDAD_MINIMA_DIAS = 3;
const CLAVES_EXCEPCION = ['aviso', 'integrity', 'paquete', 'publicada', 'revision', 'vence', 'version'];
const FECHA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const AVISO = /^(GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}|CVE-\d{4}-\d{4,})$/;

// datos: el JSON de excepciones; entradas: [{ nombre, version, integrity }] del bloqueo; ahora: ms;
// revisiones: el objeto "revisiones" de seguridad/revisiones.json (id → qué revisión fue).
// Devuelve los errores y las versiones exentas ("nombre@version" → fecha de publicación en ms).
export function revisarExcepciones(datos, entradas, ahora, revisiones) {
  const errores = [];
  const exentas = new Map();
  if (!Array.isArray(datos?.excepciones)) return { errores: ['el archivo de excepciones no tiene la lista "excepciones"'], exentas };
  if (!revisiones || typeof revisiones !== 'object' || Array.isArray(revisiones)) {
    return { errores: [`${REVISIONES} no tiene el objeto "revisiones"`], exentas };
  }
  for (const [k, x] of datos.excepciones.entries()) {
    const donde = `excepción ${k + 1}`;
    const claves = x && typeof x === 'object' ? Object.keys(x).sort() : [];
    if (claves.join() !== CLAVES_EXCEPCION.join() || !claves.every((c) => typeof x[c] === 'string' && x[c].trim())) {
      errores.push(`${donde}: lleva exactamente ${CLAVES_EXCEPCION.join(', ')}, como texto`);
      continue;
    }
    const nombre = `${x.paquete}@${x.version}`;
    const publicada = FECHA.test(x.publicada) ? Date.parse(x.publicada) : NaN;
    const vence = FECHA.test(x.vence) ? Date.parse(x.vence) : NaN;
    const antes = errores.length;
    if (!AVISO.test(x.aviso)) errores.push(`${donde} (${nombre}): aviso no válido; va un GHSA o un CVE`);
    if (!Object.hasOwn(revisiones, x.revision)) errores.push(`${donde} (${nombre}): la revisión ${x.revision} no está en "revisiones" de ${REVISIONES}`);
    if (Number.isNaN(publicada) || Number.isNaN(vence)) errores.push(`${donde} (${nombre}): fecha no válida; va en ISO, en UTC`);
    else {
      if (vence - publicada > EDAD_MINIMA_DIAS * DIA_MS) errores.push(`${donde} (${nombre}): vence más de ${EDAD_MINIMA_DIAS} días después de publicada`);
      if (ahora > vence) errores.push(`${donde} (${nombre}): vencida el ${x.vence}`);
    }
    if (!entradas.some((e) => e.nombre === x.paquete && e.version === x.version && e.integrity === x.integrity)) {
      errores.push(`${donde} (${nombre}): no coincide con el archivo de bloqueo (paquete, versión e integrity)`);
    }
    if (exentas.has(nombre)) errores.push(`${donde} (${nombre}): repetida`);
    if (errores.length === antes) exentas.set(nombre, publicada);
  }
  if (errores.length) exentas.clear();
  return { errores, exentas };
}

async function principal() {
  const ruta = process.argv[2] ?? 'package-lock.json';
  const rutaExcepciones = process.argv[3] ?? 'seguridad/excepciones-edad.json';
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

  let exentas = new Map();
  if (existsSync(rutaExcepciones)) {
    const entradas = [...porNombre].flatMap(([nombre, vs]) => vs.map(({ version, integrity }) => ({ nombre, version, integrity })));
    // Sin el registro de revisiones, ninguna excepción vale.
    const revisiones = existsSync(REVISIONES) ? JSON.parse(readFileSync(REVISIONES, 'utf8')).revisiones : null;
    const r = revisarExcepciones(JSON.parse(readFileSync(rutaExcepciones, 'utf8')), entradas, Date.now(), revisiones);
    errores.push(...r.errores);
    exentas = r.exentas;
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
      const exenta = exentas.get(`${nombre}@${version}`);
      if (exenta !== undefined && Math.abs(exenta - publicada) > 60_000) {
        errores.push(`${clave}: la excepción de ${nombre}@${version} no trae la fecha de publicación del registro (${doc.time[version]})`);
      } else if (dias < EDAD_MINIMA_DIAS && exenta === undefined) {
        errores.push(`${clave}: ${nombre}@${version} tiene ${dias.toFixed(1)} días; el mínimo es ${EDAD_MINIMA_DIAS}`);
      }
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
  const conExcepciones = exentas.size ? `; ${exentas.size} con excepción de edad: ${[...exentas.keys()].join(', ')}` : '';
  console.log(`Archivo de bloqueo aceptado: ${total} entradas del registro, con integrity y 3 días o más${resumen}${conExcepciones}.`);
}

// Corre salvo cuando lo importa otro módulo, como las pruebas. Si Node no conoce import.meta.main,
// también corre: falla cerrado (revisión EE-6).
if (import.meta.main !== false) await principal();
