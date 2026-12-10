// Reglas 1 y 3 de 03-herramientas.md §4 (revisiones I0-6 e I0-12), y el registro de las rutas
// sensibles (revisión I0-5):
// - autoría: el autor y el confirmador de cada commit son exactamente el correo de
//   seguridad/correo-autor.txt, leídos del objeto del commit (un .mailmap no los disfraza);
// - lista blanca: cada archivo coincide con seguridad/archivos-permitidos.txt, y no hay enlaces
//   ni submódulos;
// - en pre-push, además: ni etiquetas, ni borrar ramas, ni un remoto con usuario@; y al subir a
//   main, cada ruta sensible del commit con su revisión registrada (revisión EV-5). También imprime
//   las rutas sensibles que cambian desde el main del remoto, con su revisión, y se niega si ese
//   main no existe en este equipo: alguien más lo movió (revisión EE-5, punto 4);
// - registro: cada ruta sensible de un commit tiene en seguridad/revisiones.json el SHA-256 de su
//   contenido en ese commit (scripts/listas.mjs).
// Sin dependencias. Corre en el PC desde los ganchos de git y en la CI.
// Uso: node scripts/revisar-archivos.mjs pre-commit
//      node scripts/revisar-archivos.mjs pre-push <remoto> <url>   (refs por la entrada estándar)
//      node scripts/revisar-archivos.mjs historia [commit]   (sin commit: todas las referencias)
//      node scripts/revisar-archivos.mjs registro <commit>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cambiosSensibles, esSensible, leerPatrones, REGISTRO, revisarRegistro } from './listas.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

const permitidos = leerPatrones(readFileSync('seguridad/archivos-permitidos.txt', 'utf8'));
const correo = readFileSync('seguridad/correo-autor.txt', 'utf8').trim();
if (!/^\d+\+[^@\s]+@users\.noreply\.github\.com$/.test(correo)) {
  throw new Error('seguridad/correo-autor.txt no tiene un noreply de GitHub con ID');
}

// Líneas "modo sha etapa\truta" (ls-files -s) o "modo tipo sha\truta" (ls-tree -r). El objeto
// solo vale en las de ls-tree.
function entradas(salida) {
  return salida.split('\0').filter(Boolean).map((linea) => {
    const tab = linea.indexOf('\t');
    const campos = linea.slice(0, tab).split(' ');
    return { modo: campos[0], objeto: campos[2], ruta: linea.slice(tab + 1) };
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

// La lista de rutas sensibles y el registro, leídos del mismo commit que se revisa, no de la carpeta
// de trabajo. Devuelve { sensibles, registro } o { error }.
function datosDe(commit) {
  const leer = (ruta) => {
    try { return git('show', `${commit}:${ruta}`); } catch { return null; }
  };
  const lista = leer('seguridad/rutas-sensibles.txt');
  const texto = leer(REGISTRO);
  if (lista === null || texto === null) return { error: `faltan seguridad/rutas-sensibles.txt o ${REGISTRO}` };
  try { return { sensibles: leerPatrones(lista), registro: JSON.parse(texto) }; } catch { return { error: `${REGISTRO} no es JSON válido` }; }
}

// El registro de un commit: el contenido de cada archivo sensible es el de ese commit.
function revisarRegistroDe(commit) {
  const donde = `registro en ${commit.slice(0, 7)}`;
  const { sensibles, registro, error } = datosDe(commit);
  if (error) return [`${donde}: ${error}`];
  const archivos = entradas(git('ls-tree', '-r', '-z', commit)).map(({ objeto, ruta }) => {
    const hace = esSensible(ruta, sensibles) || Object.hasOwn(registro?.archivos ?? {}, ruta);
    const sha256 = hace
      ? createHash('sha256').update(execFileSync('git', ['cat-file', 'blob', objeto], { maxBuffer: 256 * 1024 * 1024 })).digest('hex')
      : undefined;
    return { ruta, sha256 };
  });
  return revisarRegistro(archivos, sensibles, registro).map((e) => `${donde}: ${e}`);
}

// Lo que cambia en main: las rutas sensibles entre el main del remoto (remoto, el SHA que git le pasa
// al gancho) y el commit que se sube, con su revisión. Las imprime y devuelve los errores.
const ARBOL_VACIO = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const tipoDe = (objeto) => {
  try { return execFileSync('git', ['cat-file', '-t', objeto], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
};
function cambiosAMain(remoto, commit) {
  const nuevo = /^0+$/.test(remoto);
  if (!nuevo && tipoDe(remoto) !== 'commit') {
    return [`main en el remoto está en ${remoto}, que no es un commit de este equipo: alguien más movió main. No se sube; es el incidente de 03-herramientas.md §4, paso 7`];
  }
  const { sensibles, registro, error } = datosDe(commit);
  if (error) return [`cambios hacia main: ${error}`];
  const cambiadas = git('diff', '--name-only', '--no-renames', '-z', nuevo ? ARBOL_VACIO : remoto, commit).split('\0').filter(Boolean);
  const presentes = new Set(git('ls-tree', '-r', '-z', '--name-only', commit).split('\0').filter(Boolean));
  const lista = cambiosSensibles(cambiadas, sensibles, registro, presentes);
  const desde = nuevo ? 'el repositorio vacío' : remoto.slice(0, 7);
  console.log(`Rutas sensibles que cambian en main, de ${desde} a ${commit.slice(0, 7)}: ${lista.length}`);
  for (const { ruta, revision } of lista) console.log(`- ${ruta} · ${revision ?? 'sin revisión registrada'}`);
  return [];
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
    const [refLocal, shaLocal, refRemoto, shaRemoto] = linea.split(' ');
    // Las etiquetas no se suben: su autor (tagger) no lo revisa nadie (revisión EC-7).
    if (refRemoto?.startsWith('refs/tags/')) { errores.push(`subir la etiqueta ${refRemoto} no se permite`); continue; }
    if (/^0+$/.test(shaLocal)) { errores.push(`borrar ${refLocal} en el remoto no se permite`); continue; }
    // A main, que publica, solo llega un commit con todas sus rutas sensibles revisadas (EV-5), y
    // antes se muestra qué rutas sensibles cambian (EE-5, punto 4).
    if (refRemoto === 'refs/heads/main') {
      if (!/^[0-9a-f]{40}$/.test(shaRemoto ?? '')) errores.push(`git no dio el SHA de main en el remoto (${shaRemoto ?? 'nada'})`);
      else errores.push(...cambiosAMain(shaRemoto, shaLocal));
      errores.push(...revisarRegistroDe(shaLocal));
    }
    shas.push(...git('rev-list', shaLocal).split('\n').filter(Boolean));
  }
  errores.push(...revisarCommits(shas));
} else if (modo === 'historia') {
  errores = revisarCommits(git('rev-list', remoto ?? '--all').split('\n').filter(Boolean));
} else if (modo === 'registro' && remoto) {
  errores = revisarRegistroDe(git('rev-parse', '--verify', `${remoto}^{commit}`).trim());
} else {
  console.error('Uso: node scripts/revisar-archivos.mjs pre-commit | pre-push <remoto> <url> | historia [commit] | registro <commit>');
  process.exit(2);
}

if (errores.length) {
  console.error(`Rechazado por scripts/revisar-archivos.mjs (${errores.length}):\n- ${errores.join('\n- ')}`);
  process.exit(1);
}
