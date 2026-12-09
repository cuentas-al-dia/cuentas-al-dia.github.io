// Reglas 1 y 3 de 03-herramientas.md §4 (revisiones I0-6 e I0-12):
// - autoría: el autor y el confirmador de cada commit son exactamente el correo de
//   seguridad/correo-autor.txt, leídos del objeto del commit (un .mailmap no los disfraza);
// - lista blanca: cada archivo coincide con seguridad/archivos-permitidos.txt, y no hay enlaces
//   ni submódulos;
// - en pre-push, además: ni etiquetas, ni borrar ramas, ni un remoto con usuario@.
// Sin dependencias. Corre en el PC desde los ganchos de git y, desde la etapa E, en la CI.
// Uso: node scripts/revisar-archivos.mjs pre-commit
//      node scripts/revisar-archivos.mjs pre-push <remoto> <url>   (refs por la entrada estándar)
//      node scripts/revisar-archivos.mjs historia
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

function aRegex(patron) {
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

const permitidos = readFileSync('seguridad/archivos-permitidos.txt', 'utf8')
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map(aRegex);
const correo = readFileSync('seguridad/correo-autor.txt', 'utf8').trim();
if (!/^\d+\+[^@\s]+@users\.noreply\.github\.com$/.test(correo)) {
  throw new Error('seguridad/correo-autor.txt no tiene un noreply de GitHub con ID');
}

// Líneas "modo sha etapa\truta" (ls-files -s) o "modo tipo sha\truta" (ls-tree -r).
function entradas(salida) {
  return salida.split('\0').filter(Boolean).map((linea) => {
    const tab = linea.indexOf('\t');
    return { modo: linea.slice(0, tab).split(' ')[0], ruta: linea.slice(tab + 1) };
  });
}

function revisarArchivos(lista, donde) {
  const errores = [];
  for (const { modo, ruta } of lista) {
    if (modo !== '100644' && modo !== '100755') errores.push(`${donde}: ${ruta} es un enlace o un submódulo (modo ${modo})`);
    else if (!permitidos.some((p) => p.test(ruta))) errores.push(`${donde}: ${ruta} no está en seguridad/archivos-permitidos.txt`);
  }
  return errores;
}

const correoDe = (identidad) => /<([^>]*)>/.exec(identidad)?.[1] ?? '';
const ROLES = { author: 'el autor', committer: 'el confirmador' };

function revisarAutoria(identidades, donde) {
  return Object.entries(identidades)
    .filter(([, c]) => c !== correo)
    .map(([rol, c]) => `${donde}: ${ROLES[rol]} es ${c || '(vacío)'}, no ${correo}`);
}

function revisarCommit(sha) {
  const cabecera = git('cat-file', 'commit', sha).split('\n\n')[0].split('\n');
  const identidades = {};
  for (const rol of Object.keys(ROLES)) identidades[rol] = correoDe(cabecera.find((l) => l.startsWith(`${rol} `)) ?? '');
  const donde = `commit ${sha.slice(0, 7)}`;
  return [...revisarAutoria(identidades, donde), ...revisarArchivos(entradas(git('ls-tree', '-r', '-z', sha)), donde)];
}

function revisarCommits(shas) {
  return [...new Set(shas)].flatMap(revisarCommit);
}

const [modo, remoto, url] = process.argv.slice(2);
let errores;
if (modo === 'pre-commit') {
  const identidades = { author: correoDe(git('var', 'GIT_AUTHOR_IDENT')), committer: correoDe(git('var', 'GIT_COMMITTER_IDENT')) };
  errores = [...revisarAutoria(identidades, 'commit nuevo'), ...revisarArchivos(entradas(git('ls-files', '-s', '-z')), 'commit nuevo')];
} else if (modo === 'pre-push') {
  errores = [];
  if (url?.includes('@')) errores.push(`el remoto ${remoto} lleva usuario@ en la URL; va sin usuario (revisión L-10)`);
  const lineas = readFileSync(0, 'utf8').split('\n').filter(Boolean);
  const shas = [];
  for (const linea of lineas) {
    const [refLocal, shaLocal, refRemoto] = linea.split(' ');
    // Las etiquetas no se suben: su autor (tagger) no lo revisa nadie (revisión EC-7).
    if (refRemoto?.startsWith('refs/tags/')) { errores.push(`subir la etiqueta ${refRemoto} no se permite`); continue; }
    if (/^0+$/.test(shaLocal)) { errores.push(`borrar ${refLocal} en el remoto no se permite`); continue; }
    shas.push(...git('rev-list', shaLocal).split('\n').filter(Boolean));
  }
  errores.push(...revisarCommits(shas));
} else if (modo === 'historia') {
  errores = revisarCommits(git('rev-list', '--all').split('\n').filter(Boolean));
} else {
  console.error('Uso: node scripts/revisar-archivos.mjs pre-commit | pre-push <remoto> <url> | historia');
  process.exit(2);
}

if (errores.length) {
  console.error(`Rechazado por scripts/revisar-archivos.mjs (${errores.length}):\n- ${errores.join('\n- ')}`);
  process.exit(1);
}
