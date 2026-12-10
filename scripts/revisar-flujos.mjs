// Regla 5 de 03-herramientas.md §4 (revisión I0-5): los flujos de GitHub Actions. Listas cerradas,
// no listas negras (revisiones EE-4 y ER-4):
// - Arriba, permissions: {} y defaults: run: shell: bash. Cada trabajo declara sus permisos: solo
//   contents: read, salvo el único trabajo que publica, que pide pages: write e id-token: write.
// - Solo los disparadores push (con branches: [main] o branches-ignore: [main], sin filtros de
//   rutas) y workflow_call (solo con outputs). El flujo que publica, solo con push a main.
// - El uses: de un paso es una de las cuatro acciones de GitHub fijadas por SHA, con las claves de
//   with de su lista; el de un trabajo, un flujo de este repositorio. runs-on fijo en ubuntu-24.04.
//   En env, solo HUELLA_CI. Ningún if en los pasos.
// - checkout con persist-credentials: false; setup-node sin caché y con la versión de Node de
//   entorno/Dockerfile.
// - El trabajo que publica declara el entorno github-pages, no tiene pasos run: y solo usa
//   deploy-pages, sin with. Ningún otro trabajo declara un entorno. La cadena es ci → compilar (la
//   única subida del artefacto) → publicar.
// - ci-verde depende de todos los demás trabajos de su flujo, es el único con if (always()) y tiene
//   un solo paso, con el run exacto que exige el éxito de cada uno.
// - Las expresiones ${{ … }}, en todo el documento, solo de la lista EXPRESIONES.
// Lee un subconjunto de YAML y falla con lo que no entiende: anclas, alias, etiquetas, claves
// repetidas, caracteres de control (también el tabulador), NEL, LS, PS, BOM y mapas en línea.
// Sin dependencias. Uso: node scripts/revisar-flujos.mjs [flujo.yml …]
//   Sin argumentos revisa .github/workflows/, que además debe tener ci.yml con ci-verde y un solo
//   trabajo que publica.
import { readFileSync, readdirSync } from 'node:fs';

// --- Lector de YAML (subconjunto) ---

// Caracteres que un lector de YAML puede tomar como salto de línea o como espacio, y que el nuestro
// no ve igual (revisión EE-3): los de control salvo \n (también el tabulador), NEL, LS, PS y BOM.
const CARACTER_RARO = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\ufeff]/;
const NOMBRE_RARO = { 0x09: 'tabulador', 0x0d: 'retorno de carro', 0x85: 'NEL', 0xfeff: 'BOM' };

export function leerYaml(texto) {
  const normal = texto.replace(/\r\n/g, '\n');
  const raro = CARACTER_RARO.exec(normal);
  if (raro) {
    const codigo = raro[0].codePointAt(0);
    const linea = normal.slice(0, raro.index).split('\n').length;
    const nombre = NOMBRE_RARO[codigo] ? ` (${NOMBRE_RARO[codigo]})` : '';
    throw new Error(`línea ${linea}: carácter no admitido U+${codigo.toString(16).toUpperCase().padStart(4, '0')}${nombre}`);
  }
  const lineas = normal.split('\n').map((original, k) => {
    const [, sangria, resto] = /^( *)(.*)$/.exec(original);
    return { n: k + 1, sangria: sangria.length, texto: resto };
  });
  let i = 0;
  const falla = (l, mensaje) => { throw new Error(`línea ${l.n}: ${mensaje}`); };
  const actual = () => {
    while (i < lineas.length && (lineas[i].texto === '' || lineas[i].texto.startsWith('#'))) i++;
    return lineas[i];
  };
  const esItem = (t) => t === '-' || t.startsWith('- ');

  // Quita un comentario: un # al principio o después de un espacio, fuera de comillas. Dentro de
  // comillas simples, '' es un apóstrofo y no cierra (revisión EE-3).
  function sinComentario(t) {
    let comilla = null;
    for (let k = 0; k < t.length; k++) {
      const c = t[k];
      if (comilla) {
        if (c === "'" && comilla === "'" && t[k + 1] === "'") k++;
        else if (c === comilla) comilla = null;
      }
      else if ((c === '"' || c === "'") && (k === 0 || /[\s[,]/.test(t[k - 1]))) comilla = c;
      else if (c === '#' && (k === 0 || t[k - 1] === ' ')) return t.slice(0, k).trimEnd();
    }
    return t.trimEnd();
  }

  function plano(v, l) {
    if (/^'(?:[^']|'')*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
    if (/^".*"$/.test(v)) {
      if (v.includes('\\')) falla(l, `escapes no admitidos: ${v}`);
      return v.slice(1, -1);
    }
    // Un valor plano que empieza por "- ", "? " o ": " es en YAML otra lista, una clave compleja o
    // un mapa (revisión EE-3).
    if (/^['"]/.test(v) || /^[&*!|>%@`{[\]},]/.test(v) || /^[-?:]( |$)/.test(v) || /: |\s#/.test(v)) falla(l, `valor no admitido: ${v}`);
    return v;
  }

  function escalar(v, l) {
    if (v === '{}') return {};
    if (v === '[]') return [];
    if (v.startsWith('[') && v.endsWith(']')) {
      return v.slice(1, -1).split(',').map((s) => plano(s.trim(), l));
    }
    return plano(v, l);
  }

  function bloqueTexto(sangriaClave) {
    const partes = [];
    let base = null;
    for (; i < lineas.length; i++) {
      const l = lineas[i];
      if (l.texto === '') { partes.push(''); continue; }
      if (l.sangria <= sangriaClave) break;
      base ??= l.sangria;
      if (l.sangria < base) falla(l, 'sangría menor dentro de un bloque de texto');
      partes.push(' '.repeat(l.sangria - base) + l.texto);
    }
    return `${partes.join('\n').replace(/\n+$/, '')}\n`;
  }

  function hijoDe(sangria) {
    const s = actual();
    return s && s.sangria > sangria ? bloque(s.sangria) : null;
  }

  function mapa(sangria, primera) {
    const obj = {};
    const entrada = (t, l) => {
      const m = /^([A-Za-z0-9_][A-Za-z0-9_.\/-]*):(?: +(.*))?$/.exec(sinComentario(t));
      if (!m) falla(l, `se esperaba "clave: valor": ${t}`);
      const [, clave, valor = ''] = m;
      if (Object.hasOwn(obj, clave)) falla(l, `clave repetida: ${clave}`);
      if (valor === '|' || valor === '|-') obj[clave] = bloqueTexto(sangria);
      else if (valor === '') obj[clave] = hijoDe(sangria);
      else obj[clave] = escalar(valor, l);
    };
    if (primera) entrada(primera.texto, primera.l);
    for (let l = actual(); l && l.sangria === sangria && !esItem(l.texto); l = actual()) {
      i++;
      entrada(l.texto, l);
    }
    const siguiente = actual();
    if (siguiente && siguiente.sangria > sangria) falla(siguiente, 'sangría inesperada');
    return obj;
  }

  function secuencia(sangria) {
    const lista = [];
    for (let l = actual(); l && l.sangria === sangria && esItem(l.texto); l = actual()) {
      i++;
      const resto = l.texto.slice(1).trimStart();
      if (resto === '' || resto.startsWith('#')) lista.push(hijoDe(sangria));
      else if (/^[A-Za-z0-9_][A-Za-z0-9_.\/-]*:( |$)/.test(resto)) {
        lista.push(mapa(sangria + l.texto.length - resto.length, { texto: resto, l }));
      } else lista.push(escalar(sinComentario(resto), l));
    }
    return lista;
  }

  function bloque(sangria) {
    const l = actual();
    if (!l || l.sangria < sangria) return null;
    if (l.sangria !== sangria) falla(l, 'sangría inesperada');
    return esItem(l.texto) ? secuencia(sangria) : mapa(sangria, null);
  }

  const doc = bloque(0);
  const sobra = actual();
  if (sobra) falla(sobra, 'contenido de más');
  return doc;
}

// --- Reglas ---

// Las únicas acciones, fijadas por SHA (03-herramientas.md §4), con las claves de with que admite
// cada una, en minúsculas: una clave con otra capitalización llegaría a la misma entrada de la
// acción (revisión EE-4). deploy-pages no lleva with: artifact_name publicaría otro artefacto.
const ACCIONES = {
  'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1': ['fetch-depth', 'persist-credentials'], // v7.0.1
  'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce': ['node-version', 'package-manager-cache'], // v7.2.0
  'actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9': ['path'], // v5.0.0
  'actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346': [], // v5.0.1
};
const nombreDe = (uses) => uses.slice(0, uses.indexOf('@'));
const FLUJO_LOCAL = /^\.\/\.github\/workflows\/[a-z0-9-]+\.yml$/;
const FLUJO_CI = './.github/workflows/ci.yml';
const MAQUINA = 'ubuntu-24.04';
const CLAVES_FLUJO = new Set(['name', 'on', 'permissions', 'defaults', 'concurrency', 'jobs']);
const CLAVES_TRABAJO = new Set(['name', 'runs-on', 'permissions', 'needs', 'if', 'steps', 'outputs', 'environment', 'uses', 'timeout-minutes']);
const CLAVES_PASO = new Set(['name', 'id', 'uses', 'with', 'run', 'env']);
// Las variables de entorno de un paso: NODE_OPTIONS y parecidas cambian lo que hace node.
const VARIABLES_PASO = new Set(['HUELLA_CI']);
// Las únicas expresiones, en todo el documento (revisión EE-4). Una lista cerrada, porque buscar
// "secrets" no ve format('{0}', secrets.X), toJSON(github) ni github['token']. always() va aparte:
// solo en el if de ci-verde.
const EXPRESIONES = [
  /^\$\{\{ needs\.[a-z0-9-]+\.result \}\}$/,
  /^\$\{\{ jobs\.verificar\.outputs\.huella \}\}$/,
  /^\$\{\{ steps\.compilar\.outputs\.huella \}\}$/,
  /^\$\{\{ needs\.ci\.outputs\.huella \}\}$/,
  /^\$\{\{ steps\.deployment\.outputs\.page_url \}\}$/,
];
const SIEMPRE = '${{ always() }}';
const esMapa = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const comoLista = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

// Recorre todos los textos del documento, con su ruta.
function* textos(v, ruta = '') {
  if (typeof v === 'string') yield [ruta, v];
  else if (Array.isArray(v)) for (const [k, x] of v.entries()) yield* textos(x, `${ruta}[${k}]`);
  else if (esMapa(v)) for (const [k, x] of Object.entries(v)) yield* textos(x, ruta ? `${ruta}.${k}` : k);
}

export function versionNodeDe(dockerfile) {
  const m = /^FROM node:(\d+\.\d+\.\d+)-/m.exec(dockerfile);
  if (!m) throw new Error('entorno/Dockerfile no fija la versión de Node');
  return m[1];
}

// Devuelve los errores del flujo y los trabajos que publican ("archivo: trabajo").
export function revisarFlujo(archivo, doc, versionNode) {
  const errores = [];
  const publicadores = [];
  const e = (m) => errores.push(`${archivo}: ${m}`);
  if (!esMapa(doc)) return { errores: [`${archivo}: no es un mapa`], publicadores };

  for (const k of Object.keys(doc)) if (!CLAVES_FLUJO.has(k)) e(`clave no admitida arriba: ${k}`);
  if (!esMapa(doc.permissions) || Object.keys(doc.permissions).length) e('arriba va permissions: {}');
  // Sin defaults, bash corre sin pipefail; con otro shell, una plantilla propia puede quitar el
  // set -e y dejar en verde un paso que falló (revisión EE-4).
  const d = doc.defaults;
  if (!esMapa(d) || Object.keys(d).join() !== 'run' || !esMapa(d.run) || Object.keys(d.run).join() !== 'shell' || d.run.shell !== 'bash') {
    e('arriba va defaults: run: shell: bash, y nada más');
  }

  for (const [ruta, t] of textos(doc)) {
    const expresiones = t.match(/\$\{\{[\s\S]*?\}\}/g) ?? [];
    if (expresiones.length !== (t.match(/\$\{\{/g) ?? []).length) e(`${ruta}: expresión sin cerrar o anidada`);
    for (const x of expresiones) {
      const admitida = x === SIEMPRE ? ruta === 'jobs.ci-verde.if' : EXPRESIONES.some((r) => r.test(x));
      if (!admitida) e(`${ruta}: expresión no admitida: ${x}`);
    }
  }

  if (doc.on === undefined) e('falta on');
  else if (!esMapa(doc.on) || !Object.keys(doc.on).length) e('on va como mapa, con push o workflow_call');
  const disparadores = esMapa(doc.on) ? doc.on : {};
  for (const [nombre, valor] of Object.entries(disparadores)) {
    if (nombre === 'workflow_call') {
      // Sin inputs ni secrets: entre flujos solo pasa la huella (revisión ER-4).
      if (valor !== null && !(esMapa(valor) && Object.keys(valor).every((k) => k === 'outputs'))) e('workflow_call solo lleva outputs');
      continue;
    }
    if (nombre !== 'push') { e(`disparador no admitido: ${nombre}`); continue; }
    const claves = esMapa(valor) ? Object.keys(valor) : [];
    const rama = claves.length === 1 && ['branches', 'branches-ignore'].includes(claves[0]) ? valor[claves[0]] : null;
    if (!Array.isArray(rama) || rama.length !== 1 || rama[0] !== 'main') {
      e('push lleva solo branches: [main] o branches-ignore: [main], sin filtros de rutas');
    }
  }
  const soloPushAMain = Object.keys(disparadores).length === 1 && esMapa(disparadores.push)
    && Array.isArray(disparadores.push.branches) && disparadores.push.branches.join() === 'main';

  const trabajos = esMapa(doc.jobs) ? doc.jobs : {};
  if (!Object.keys(trabajos).length) e('no tiene trabajos');
  const publicanAqui = [];
  const suben = [];
  for (const [nombre, t] of Object.entries(trabajos)) {
    const et = (m) => e(`trabajo ${nombre}: ${m}`);
    if (!esMapa(t)) { et('no es un mapa'); continue; }
    for (const k of Object.keys(t)) if (!CLAVES_TRABAJO.has(k)) et(`clave no admitida: ${k}`);
    // Un if: false en un trabajo lo salta y cuenta como éxito para quien no lo exige (EE-4).
    if (Object.hasOwn(t, 'if') && nombre !== 'ci-verde') et('solo ci-verde lleva if');

    if (!Object.hasOwn(t, 'permissions') || !esMapa(t.permissions)) et('declara sus permissions');
    const permisos = esMapa(t.permissions) ? t.permissions : {};
    const publica = Object.hasOwn(permisos, 'pages') || Object.hasOwn(permisos, 'id-token');
    for (const [p, v] of Object.entries(permisos)) {
      const valido = (p === 'contents' && v === 'read') || (publica && (p === 'pages' || p === 'id-token') && v === 'write');
      if (!valido) et(`permiso no admitido: ${p}: ${v}`);
    }

    const entorno = esMapa(t.environment) ? t.environment.name : t.environment;
    if (publica) {
      publicadores.push(`${archivo}: ${nombre}`);
      publicanAqui.push(nombre);
      if (permisos.pages !== 'write' || permisos['id-token'] !== 'write') et('el trabajo que publica pide pages: write e id-token: write');
      if (entorno !== 'github-pages') et('el trabajo que publica declara environment github-pages');
      if (!soloPushAMain) et('el flujo que publica corre solo con push a main');
      const pasos = comoLista(t.steps);
      if (!pasos.length || pasos.some((p) => !esMapa(p) || Object.hasOwn(p, 'run') || !/^actions\/deploy-pages@/.test(p.uses ?? ''))) {
        et('el trabajo que publica no tiene pasos run: y solo usa actions/deploy-pages');
      }
    } else if (t.environment !== undefined) {
      et('solo el trabajo que publica declara un entorno');
    }

    if (Object.hasOwn(t, 'uses')) {
      if (!FLUJO_LOCAL.test(t.uses)) et(`uses de trabajo no admitido: ${t.uses}`);
      if (Object.hasOwn(t, 'steps')) et('un trabajo con uses no lleva steps');
      continue;
    }
    if (t['runs-on'] !== MAQUINA) et(`runs-on va fijo en ${MAQUINA}`);
    if (!Array.isArray(t.steps) || !t.steps.length) { et('no tiene steps'); continue; }
    for (const [k, paso] of t.steps.entries()) {
      const ep = (m) => et(`paso ${k + 1}: ${m}`);
      if (!esMapa(paso)) { ep('no es un mapa'); continue; }
      for (const c of Object.keys(paso)) if (!CLAVES_PASO.has(c)) ep(`clave no admitida: ${c}`);
      if (Object.hasOwn(paso, 'env')) {
        if (!esMapa(paso.env)) ep('env va como mapa');
        else for (const v of Object.keys(paso.env)) if (!VARIABLES_PASO.has(v)) ep(`variable de entorno no admitida: ${v}`);
      }
      if (Object.hasOwn(paso, 'uses') === Object.hasOwn(paso, 'run')) { ep('lleva uses o run, uno de los dos'); continue; }
      if (Object.hasOwn(paso, 'run')) continue;
      if (!Object.hasOwn(ACCIONES, paso.uses)) { ep(`acción no admitida o sin SHA completo: ${paso.uses}`); continue; }
      if (Object.hasOwn(paso, 'with') && !esMapa(paso.with)) { ep('with va como mapa'); continue; }
      const con = paso.with ?? {};
      const accion = nombreDe(paso.uses);
      for (const c of Object.keys(con)) if (!ACCIONES[paso.uses].includes(c)) ep(`${accion} no admite with: ${c}`);
      if (accion === 'actions/checkout' && con['persist-credentials'] !== 'false') ep('checkout lleva persist-credentials: false');
      if (accion === 'actions/setup-node') {
        if (con['package-manager-cache'] !== 'false') ep('setup-node lleva package-manager-cache: false');
        if (con['node-version'] !== versionNode) ep(`setup-node lleva node-version: ${versionNode}, la de entorno/Dockerfile`);
      }
      if (accion === 'actions/upload-pages-artifact') suben.push(nombre);
    }
  }

  // La cadena del flujo que publica (revisión EE-4): ci, la CI de este repositorio; compilar, que
  // depende de ci y es el único que sube el artefacto; y el trabajo que publica, que depende de
  // compilar. Así nada que no haya pasado la CI llega al artefacto que se publica.
  if (publicanAqui.length) {
    const cadena = publicanAqui.every((n) => comoLista(trabajos[n].needs).join() === 'compilar')
      && esMapa(trabajos.compilar) && comoLista(trabajos.compilar.needs).join() === 'ci'
      && esMapa(trabajos.ci) && trabajos.ci.uses === FLUJO_CI;
    if (!cadena) e(`el flujo que publica va así: ci (uses: ${FLUJO_CI}), compilar con needs: [ci] y el trabajo que publica con needs: [compilar]`);
    if (!suben.includes('compilar')) e('compilar sube el artefacto con actions/upload-pages-artifact');
  }
  for (const n of suben) {
    if (n !== 'compilar' || !publicanAqui.length) e(`trabajo ${n}: actions/upload-pages-artifact solo va en compilar, en el flujo que publica`);
  }

  if (Object.hasOwn(trabajos, 'ci-verde')) {
    const v = esMapa(trabajos['ci-verde']) ? trabajos['ci-verde'] : {};
    const otros = Object.keys(trabajos).filter((n) => n !== 'ci-verde').sort();
    const necesita = comoLista(v.needs).slice().sort();
    if (necesita.join() !== otros.join()) e(`ci-verde depende de todos los demás trabajos (${otros.join(', ')}), no de ${necesita.join(', ') || 'ninguno'}`);
    if (v.if !== SIEMPRE) e(`ci-verde lleva if: ${SIEMPRE}`);
    // Un solo paso con el run exacto: ni "|| true" ni un "exit 0" antes de las comprobaciones (EE-4).
    const esperado = `${otros.map((n) => `test "\${{ needs.${n}.result }}" = "success"`).join('\n')}\n`;
    const pasos = comoLista(v.steps);
    const [paso] = pasos;
    if (pasos.length !== 1 || !esMapa(paso) || Object.keys(paso).some((c) => c !== 'name' && c !== 'run') || paso.run !== esperado) {
      e(`ci-verde lleva un solo paso, solo con name y run, y su run es exactamente:\n${esperado}`);
    }
  }
  return { errores, publicadores };
}

// --- Uso por consola ---

function principal() {
  const args = process.argv.slice(2);
  const porDefecto = !args.length;
  const archivos = porDefecto
    ? readdirSync('.github/workflows').map((f) => `.github/workflows/${f}`).sort()
    : args;
  const versionNode = versionNodeDe(readFileSync('entorno/Dockerfile', 'utf8'));
  const errores = [];
  const publicadores = [];
  const docs = {};
  for (const archivo of archivos) {
    if (!archivo.endsWith('.yml')) { errores.push(`${archivo}: los flujos terminan en .yml`); continue; }
    try {
      docs[archivo] = leerYaml(readFileSync(archivo, 'utf8'));
    } catch (error) {
      errores.push(`${archivo}: ${error.message}`);
      continue;
    }
    const r = revisarFlujo(archivo, docs[archivo], versionNode);
    errores.push(...r.errores);
    publicadores.push(...r.publicadores);
  }
  if (publicadores.length > 1) errores.push(`hay ${publicadores.length} trabajos que publican; debe haber uno: ${publicadores.join('; ')}`);
  if (porDefecto) {
    if (publicadores.length === 0) errores.push('ningún trabajo publica');
    if (!docs['.github/workflows/ci.yml']?.jobs?.['ci-verde']) errores.push('.github/workflows/ci.yml no tiene el trabajo ci-verde');
  }
  if (errores.length) {
    console.error(`Flujos rechazados por scripts/revisar-flujos.mjs (${errores.length}):\n- ${errores.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`Flujos aceptados: ${archivos.length} archivos; publica ${publicadores.join(', ') || 'ninguno'}.`);
}

// Corre salvo cuando lo importa otro módulo, como las pruebas. Si Node no conoce import.meta.main,
// también corre: falla cerrado (revisión EE-6).
if (import.meta.main !== false) principal();
