// Listas de rutas (seguridad/archivos-permitidos.txt y seguridad/rutas-sensibles.txt) y el registro
// de revisiones de las rutas sensibles (03-herramientas.md §4; revisión I0-5). Funciones puras, sin
// dependencias: las usan scripts/revisar-archivos.mjs y las pruebas de pruebas/unidad/.
// Sintaxis de las listas: una ruta por línea; * es cualquier texto sin /, y ** cualquier número de
// carpetas; # comenta.

export const REGISTRO = 'seguridad/revisiones.json';

export function aRegex(patron) {
  let r = '';
  for (let i = 0; i < patron.length; i++) {
    const c = patron[i];
    if (c === '*' && patron[i + 1] === '*') {
      if (patron[i + 2] === '/') { r += '(?:.*/)?'; i += 2; } else { r += '.*'; i += 1; }
    } else if (c === '*') {
      r += '[^/]*';
    } else {
      r += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${r}$`);
}

export const leerPatrones = (texto) => texto.split(/\r?\n/)
  .map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map(aRegex);

// Rutas sensibles siempre, diga lo que diga seguridad/rutas-sensibles.txt del commit (revisión
// EE-5, punto 1): esa lista sale del mismo commit que se revisa, y un commit podría quitarse rutas
// a sí mismo. El envoltorio vigila este archivo, así que el mínimo no cambia sin que se vea.
export const MINIMO_SENSIBLE = [
  '.github/**', 'scripts/**', 'seguridad/**', '.npmrc', 'package.json', 'package-lock.json', 'compose.yaml', 'entorno/**',
].map(aRegex);

// sensibles: los patrones de la lista del commit. El registro no se registra a sí mismo.
export const esSensible = (ruta, sensibles) => ruta !== REGISTRO
  && (MINIMO_SENSIBLE.some((p) => p.test(ruta)) || sensibles.some((p) => p.test(ruta)));

// Las rutas sensibles que cambian al subir a main (revisión EE-5, punto 4), en orden, cada una con
// la revisión del registro del commit que se sube: "borrada" si ya no está en el commit, o null si
// no tiene revisión (entonces revisarRegistro ya da el error). cambiadas: las rutas de
// git diff --name-only; presentes: un Set con las rutas del commit.
export function cambiosSensibles(cambiadas, sensibles, registro, presentes) {
  const archivos = registro?.archivos;
  return [...new Set(cambiadas)].filter((ruta) => esSensible(ruta, sensibles)).sort().map((ruta) => {
    if (!presentes.has(ruta)) return { ruta, revision: 'borrada' };
    const entrada = archivos && Object.hasOwn(archivos, ruta) ? archivos[ruta] : null;
    return { ruta, revision: typeof entrada?.revision === 'string' ? entrada.revision : null };
  });
}

// El registro: { "nota": "…", "revisiones": { id: "qué revisión fue" },
//                "archivos": { ruta: { "sha256": "…", "revision": id } } }.
// archivos: [{ ruta, sha256 }] de un commit (sha256 solo hace falta en las rutas sensibles y en las
// del registro). Devuelve la lista de errores; vacía si cada ruta sensible tiene su revisión.
export function revisarRegistro(archivos, sensibles, registro) {
  if (!registro || typeof registro !== 'object' || Array.isArray(registro)) return ['el registro no es un objeto'];
  const { revisiones, archivos: registrados } = registro;
  const esObjeto = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if (!esObjeto(revisiones) || !esObjeto(registrados)) return ['el registro no tiene "revisiones" y "archivos"'];
  const errores = [];
  for (const [id, texto] of Object.entries(revisiones)) {
    if (typeof texto !== 'string' || !texto.trim()) errores.push(`la revisión ${id} no dice cuál es`);
  }
  const delCommit = new Map(archivos.map((a) => [a.ruta, a.sha256]));

  for (const [ruta, sha256] of delCommit) {
    if (!esSensible(ruta, sensibles)) continue;
    if (!Object.hasOwn(registrados, ruta)) errores.push(`${ruta}: ruta sensible sin revisión registrada`);
    else if (registrados[ruta]?.sha256 !== sha256) errores.push(`${ruta}: cambió desde su revisión registrada`);
  }
  for (const [ruta, entrada] of Object.entries(registrados)) {
    if (!delCommit.has(ruta)) errores.push(`${ruta}: está en el registro, pero no en el commit`);
    else if (!esSensible(ruta, sensibles)) errores.push(`${ruta}: está en el registro, pero no es una ruta sensible`);
    if (!esObjeto(entrada) || Object.keys(entrada).sort().join() !== 'revision,sha256') {
      errores.push(`${ruta}: la entrada lleva solo sha256 y revision`);
      continue;
    }
    if (!/^[0-9a-f]{64}$/.test(entrada.sha256)) errores.push(`${ruta}: sha256 no válido`);
    if (typeof entrada.revision !== 'string' || !Object.hasOwn(revisiones, entrada.revision)) {
      errores.push(`${ruta}: la revisión ${entrada.revision} no está en "revisiones"`);
    }
  }
  return errores;
}
