// Regla 5 de 03-herramientas.md §4 (revisión I0-5): los flujos de GitHub Actions.
// - Arriba, permissions: {}. Cada trabajo declara sus permisos: solo contents: read, salvo el único
//   trabajo que publica, que pide pages: write e id-token: write.
// - Solo los disparadores push y workflow_call, sin filtros de rutas. El flujo que publica, solo
//   con push a main.
// - El uses: de un paso es una acción de GitHub (actions/…) fijada por SHA completo; el de un
//   trabajo, un flujo de este repositorio.
// - checkout con persist-credentials: false; setup-node sin caché y con la versión de Node de
//   entorno/Dockerfile.
// - El trabajo que publica declara el entorno github-pages, no tiene pasos run: y solo usa
//   deploy-pages. Ningún otro trabajo declara un entorno.
// - ci-verde depende de todos los demás trabajos de su flujo, corre siempre y exige el éxito de
//   cada uno.
// - Sin secretos ni github.token, y en run: solo las expresiones needs.<trabajo>.result.
// Lee un subconjunto de YAML y falla con lo que no entiende: anclas, alias, etiquetas, claves
// repetidas, tabuladores en la sangría y mapas en línea.
// Sin dependencias. Uso: node scripts/revisar-flujos.mjs [flujo.yml …]
//   Sin argumentos revisa .github/workflows/, que además debe tener ci.yml con ci-verde y un solo
//   trabajo que publica.
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// --- Lector de YAML (subconjunto) ---

export function leerYaml(texto) {
  const lineas = texto.split(/\r?\n/).map((original, k) => {
    const [, sangria, resto] = /^([ \t]*)(.*)$/.exec(original);
    if (sangria.includes('\t')) throw new Error(`línea ${k + 1}: tabulador en la sangría`);
    return { n: k + 1, sangria: sangria.length, texto: resto };
  });
  let i = 0;
  const falla = (l, mensaje) => { throw new Error(`línea ${l.n}: ${mensaje}`); };
  const actual = () => {
    while (i < lineas.length && (lineas[i].texto === '' || lineas[i].texto.startsWith('#'))) i++;
    return lineas[i];
  };
  const esItem = (t) => t === '-' || t.startsWith('- ');

  // Quita un comentario: un # al principio o después de un espacio, fuera de comillas.
  function sinComentario(t) {
    let comilla = null;
    for (let k = 0; k < t.length; k++) {
      const c = t[k];
      if (comilla) { if (c === comilla) comilla = null; }
      else if ((c === '"' || c === "'") && (k === 0 || /[\s[,]/.test(t[k - 1]))) comilla = c;
      else if (c === '#' && (k === 0 || t[k - 1] === ' ')) return t.slice(0, k).trimEnd();
    }
    return t.trimEnd();
  }

  function plano(v, l) {
    if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
    if (/^".*"$/.test(v)) {
      if (v.includes('\\')) falla(l, `escapes no admitidos: ${v}`);
      return v.slice(1, -1);
    }
    if (/^['"]/.test(v) || /^[&*!|>%@`{[\]},]/.test(v) || /: |\s#/.test(v)) falla(l, `valor no admitido: ${v}`);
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

const ACCION = /^actions\/[a-z0-9-]+@[0-9a-f]{40}$/;
const FLUJO_LOCAL = /^\.\/\.github\/workflows\/[a-z0-9-]+\.yml$/;
const CLAVES_FLUJO = new Set(['name', 'on', 'permissions', 'defaults', 'concurrency', 'jobs']);
const CLAVES_TRABAJO = new Set(['name', 'runs-on', 'permissions', 'needs', 'if', 'steps', 'outputs', 'environment', 'uses', 'timeout-minutes']);
const CLAVES_PASO = new Set(['name', 'id', 'uses', 'with', 'run', 'env', 'if']);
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

  for (const [ruta, t] of textos(doc)) {
    if (/\$\{\{[^}]*\b(secrets|github\.token)\b/.test(t)) e(`${ruta}: usa secretos o github.token`);
  }

  const disparadores = esMapa(doc.on) ? doc.on : {};
  if (!esMapa(doc.on) || !Object.keys(disparadores).length) e('falta on');
  for (const [nombre, valor] of Object.entries(disparadores)) {
    if (nombre === 'workflow_call') continue;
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
  for (const [nombre, t] of Object.entries(trabajos)) {
    const et = (m) => e(`trabajo ${nombre}: ${m}`);
    if (!esMapa(t)) { et('no es un mapa'); continue; }
    for (const k of Object.keys(t)) if (!CLAVES_TRABAJO.has(k)) et(`clave no admitida: ${k}`);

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
    if (!Array.isArray(t.steps) || !t.steps.length) { et('no tiene steps'); continue; }
    for (const [k, paso] of t.steps.entries()) {
      const ep = (m) => et(`paso ${k + 1}: ${m}`);
      if (!esMapa(paso)) { ep('no es un mapa'); continue; }
      for (const c of Object.keys(paso)) if (!CLAVES_PASO.has(c)) ep(`clave no admitida: ${c}`);
      if (Object.hasOwn(paso, 'uses') === Object.hasOwn(paso, 'run')) { ep('lleva uses o run, uno de los dos'); continue; }
      if (Object.hasOwn(paso, 'run')) {
        for (const expresion of String(paso.run).match(/\$\{\{[\s\S]*?\}\}/g) ?? []) {
          if (!/^\$\{\{ needs\.[a-z0-9-]+\.result \}\}$/.test(expresion)) ep(`expresión no admitida en run: ${expresion}`);
        }
        continue;
      }
      const con = esMapa(paso.with) ? paso.with : {};
      if (!ACCION.test(paso.uses)) { ep(`acción no admitida o sin SHA completo: ${paso.uses}`); continue; }
      if (paso.uses.startsWith('actions/checkout@') && con['persist-credentials'] !== 'false') ep('checkout lleva persist-credentials: false');
      if (paso.uses.startsWith('actions/setup-node@')) {
        if (con['package-manager-cache'] !== 'false') ep('setup-node lleva package-manager-cache: false');
        if (con['node-version'] !== versionNode) ep(`setup-node lleva node-version: ${versionNode}, la de entorno/Dockerfile`);
      }
    }
  }

  if (Object.hasOwn(trabajos, 'ci-verde')) {
    const v = trabajos['ci-verde'];
    const otros = Object.keys(trabajos).filter((n) => n !== 'ci-verde').sort();
    const necesita = comoLista(v.needs).slice().sort();
    if (necesita.join() !== otros.join()) e(`ci-verde depende de todos los demás trabajos (${otros.join(', ')}), no de ${necesita.join(', ') || 'ninguno'}`);
    if (v.if !== '${{ always() }}') e('ci-verde lleva if: ${{ always() }}');
    const run = comoLista(v.steps).map((p) => (esMapa(p) ? p.run ?? '' : '')).join('\n');
    for (const n of otros) {
      if (!run.includes(`test "\${{ needs.${n}.result }}" = "success"`)) e(`ci-verde no exige el éxito de ${n}`);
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
