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
    if (!/\ssrc="\/[^"]+"/i.test(etiqueta)) errores.push(`script sin src propio: ${etiqueta}`);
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

// Código compilado: sin eval, sin new Function y, en los workers, sin importScripts.
export function revisarScript(codigo, { esWorker }) {
  const errores = [];
  if (/(^|[^.\w$])eval\s*\(/.test(codigo)) errores.push('llama a eval');
  if (/new\s+Function\s*\(/.test(codigo)) errores.push('usa new Function');
  if (esWorker && /importScripts\s*\(/.test(codigo)) errores.push('usa importScripts');
  return errores;
}

// Lista de precarga del service worker: rutas propias, sin repetir y en orden fijo.
export function listaDePrecarga(rutas) {
  const lista = [...new Set(rutas.map(rutaSegura))].sort();
  if (lista.length !== rutas.length) throw new Error('la lista de precarga tiene rutas repetidas');
  if (lista.includes('/sw.js')) throw new Error('sw.js no va en su propia lista de precarga');
  return lista;
}
