// Revisiones de lo compilado (03-herramientas.md §4, regla 6; revisión I0-10). Funciones puras, sin
// dependencias: las usan scripts/compilar.mjs y las pruebas de pruebas/unidad/.

// La política aprobada (seguridad/politica-contenido.txt): una directiva por línea; # comenta.
export function leerPolitica(texto) {
  const directivas = texto.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (!directivas.length) throw new Error('la política aprobada está vacía');
  for (const d of directivas) {
    if (!/^[a-z-]+( [^;"<>]+)?$/.test(d)) throw new Error(`directiva no válida en la política aprobada: ${d}`);
  }
  return directivas;
}

export const metaPolitica = (directivas) =>
  `<meta http-equiv="Content-Security-Policy" content="${directivas.join('; ')}">`;

// Reemplaza cada {{MARCADOR}} una sola vez. Falla si un marcador falta, se repite o sobra.
export function reemplazarMarcadores(plantilla, valores) {
  let salida = plantilla;
  for (const [nombre, valor] of Object.entries(valores)) {
    const marca = `{{${nombre}}}`;
    const veces = salida.split(marca).length - 1;
    if (veces !== 1) throw new Error(`el marcador ${marca} aparece ${veces} veces en la plantilla; debe aparecer una`);
    salida = salida.replace(marca, () => valor);
  }
  const resto = salida.match(/\{\{[A-Z_]+\}\}/);
  if (resto) throw new Error(`queda un marcador sin reemplazar: ${resto[0]}`);
  return salida;
}

// Rutas que entran en el HTML y en la precarga: solo rutas propias, sin comillas ni espacios.
export function rutaSegura(ruta) {
  if (ruta === '/') return ruta;
  if (!/^\/[a-z0-9][a-z0-9._/-]*$/i.test(ruta) || ruta.includes('..') || ruta.includes('//')) {
    throw new Error(`ruta no segura para el HTML: ${ruta}`);
  }
  return ruta;
}

// Texto plano que entra en el HTML (el título): sin caracteres de marcado.
export function textoSeguro(texto) {
  if (/[<>&"']/.test(texto)) throw new Error(`texto con caracteres de marcado: ${texto}`);
  return texto;
}

// Un HTML compilado: la política aprobada como primer elemento de <head>, nada en línea.
export function revisarHtml(html, directivas) {
  const errores = [];
  const cabeza = /<head>\s*(<meta[^>]*>)/i.exec(html);
  if (!cabeza) errores.push('el primer elemento de <head> no es un <meta>');
  else if (cabeza[1] !== metaPolitica(directivas)) errores.push('el primer elemento de <head> no es la política aprobada');
  const politicas = html.match(/http-equiv\s*=\s*"?content-security-policy/gi) ?? [];
  if (politicas.length !== 1) errores.push(`hay ${politicas.length} políticas en el HTML; debe haber una`);
  for (const etiqueta of html.match(/<script\b[^>]*>/gi) ?? []) {
    // "//otro/a.js" no es propio: es otro origen con el mismo esquema (revisión ED-7).
    if (!/\ssrc="\/(?!\/)[^"]+"/i.test(etiqueta)) errores.push(`script sin src propio: ${etiqueta}`);
  }
  for (const contenido of html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/gi) ?? []) {
    if (!/^<script\b[^>]*><\/script>$/i.test(contenido)) errores.push('script con contenido en línea');
  }
  if (/<style\b/i.test(html)) errores.push('etiqueta <style>');
  if (/\sstyle\s*=/i.test(html)) errores.push('atributo style');
  const eventos = html.match(/\son[a-z]+\s*=/gi);
  if (eventos) errores.push(`atributos de eventos: ${eventos.join(', ').trim()}`);
  if (/javascript:/i.test(html)) errores.push('una dirección javascript:');
  return errores;
}

// Código compilado: sin eval ni new Function. Los workers no tienen política de contenido, así que
// esta revisión es su única barrera contra eval y contra código de otros orígenes (revisión ED-7):
// en ellos además se rechazan eval como palabra (también self.eval y (0,eval)), Function( con o
// sin new, import( dinámico e importScripts(. Sirve contra errores propios, no contra una
// dependencia maliciosa.
export function revisarScript(codigo, { esWorker }) {
  const errores = [];
  if (/(^|[^.\w$])eval\s*\(/.test(codigo)) errores.push('llama a eval');
  if (/new\s+Function\s*\(/.test(codigo)) errores.push('usa new Function');
  if (esWorker) {
    if (/(^|[^\w$])eval($|[^\w$])/.test(codigo)) errores.push('nombra eval');
    if (/(^|[^\w$.])Function\s*\(/.test(codigo)) errores.push('llama a Function');
    if (/(^|[^\w$.])import\s*\(/.test(codigo)) errores.push('usa import() dinámico');
    if (/importScripts\s*\(/.test(codigo)) errores.push('usa importScripts');
  }
  return errores;
}

// Lo que tiene un lugar fijo en dist (03 §4, regla 6; revisión ED-2): sw.js en la raíz y sin hash,
// porque su dirección es la que registra la app y no puede cambiar entre versiones; y el worker de
// SQLite en la carpeta de su versión, junto a su sqlite3.wasm.
export function revisarEstructura(rutas, { versionSqlite, rutaWorker }) {
  const errores = [];
  const carpeta = `/assets/sqlite-${versionSqlite}/`;
  if (!rutas.includes('/sw.js')) errores.push('sw.js no está en la raíz con ese nombre exacto');
  if (!rutaWorker.startsWith(carpeta) || rutaWorker.slice(carpeta.length).includes('/')) errores.push('el worker de SQLite no está en su carpeta');
  else if (!rutas.includes(rutaWorker)) errores.push('falta el worker de SQLite');
  if (!rutas.includes(`${carpeta}sqlite3.wasm`)) errores.push('falta sqlite3.wasm junto al worker');
  return errores;
}

// Lista de precarga del service worker: rutas propias, sin repetir y en orden fijo.
export function listaDePrecarga(rutas) {
  const lista = [...new Set(rutas.map(rutaSegura))].sort();
  if (lista.length !== rutas.length) throw new Error('la lista de precarga tiene rutas repetidas');
  if (lista.includes('/sw.js')) throw new Error('sw.js no va en su propia lista de precarga');
  return lista;
}
