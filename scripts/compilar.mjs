// Compila la app en dist/ (03-herramientas.md §1 y §4; PD §4.3; 06-plan-etapa-d.md, paso 4).
// Corre en el contenedor sin red (subcomando compilar del envoltorio). Usa la API de esbuild.
// 1. El worker de SQLite, en una carpeta con la versión del paquete, junto a sqlite3.wasm.
// 2. El script y el CSS contra marcos, y la app con su CSS, con nombres con hash.
// 3. Íconos, manifiesto, licencias.txt y privacidad.html.
// 4. La versión: la huella de todo lo anterior. 5. index.html y sw.js con la lista de precarga.
// 6. Las revisiones de lo compilado; si alguna falla, la compilación falla.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { COLOR_FONDO, png } from './iconos.mjs';
import {
  leerPolitica, listaDePrecarga, metaPolitica, reemplazarMarcadores, revisarEstructura, revisarHtml, revisarScript, rutaSegura, textoSeguro,
} from './revisiones.mjs';

const DIST = 'dist';
const SQLITE = 'node_modules/@sqlite.org/sqlite-wasm';
const OBJETIVO = ['chrome120', 'edge120'];
const sha256 = (datos) => createHash('sha256').update(datos).digest('hex');
const ruta = (archivo) => `/${relative(DIST, archivo).replace(/\\/g, '/')}`;

// dist/ es un volumen: se vacía su contenido, no la carpeta.
const vaciarDist = () => {
  for (const entrada of readdirSync(DIST)) rmSync(join(DIST, entrada), { recursive: true });
};
vaciarDist();
// Una compilación que falla, por una revisión o por cualquier error, no queda en dist: servir no
// debe servirla (revisión ED-3).
process.on('exit', (codigo) => {
  if (codigo !== 0) vaciarDist();
});

// Nombre y descripción de la app, para el título y el manifiesto: datos, no código. Así compilar no
// ejecuta nada de src/, que no es una ruta sensible (revisión EE-5, punto 2).
const CLAVES_NOMBRES = ['descripcion', 'nombre', 'nombreCorto'];
const nombres = JSON.parse(readFileSync('src/manifiesto.json', 'utf8'));
if (!nombres || typeof nombres !== 'object' || Array.isArray(nombres) || Object.keys(nombres).sort().join() !== CLAVES_NOMBRES.join()
  || !CLAVES_NOMBRES.every((c) => typeof nombres[c] === 'string' && /^[^\p{C}]{1,100}$/u.test(nombres[c]))) {
  throw new Error('src/manifiesto.json lleva exactamente nombre, nombreCorto y descripcion, como texto de 1 a 100 caracteres, sin caracteres de control ni de formato');
}

const comunes = { bundle: true, minify: true, metafile: true, target: OBJETIVO, platform: 'browser', logLevel: 'warning', charset: 'utf8' };
const salidas = (resultado) => Object.keys(resultado.metafile.outputs).filter((f) => !f.endsWith('.map'));

// 1. Worker de SQLite y su .wasm, juntos (D-029): SQLite lo busca con new URL('sqlite3.wasm', import.meta.url).
const versionSqlite = JSON.parse(readFileSync(`${SQLITE}/package.json`, 'utf8')).version;
const carpetaSqlite = join(DIST, 'assets', `sqlite-${versionSqlite}`);
const worker = await build({
  ...comunes,
  entryPoints: { sqlite: 'src/trabajadores/sqlite.ts' },
  format: 'esm',
  outdir: carpetaSqlite,
  entryNames: '[name]-[hash]',
});
const [archivoWorker] = salidas(worker);
copyFileSync(`${SQLITE}/dist/sqlite3.wasm`, join(carpetaSqlite, 'sqlite3.wasm'));
const rutaWorker = rutaSegura(ruta(archivoWorker));

// 2. Contra marcos (script clásico que corre antes que todo) y la app.
const contraMarcos = await build({
  ...comunes,
  entryPoints: { 'contra-marcos': 'src/contra-marcos.ts', 'contra-marcos-estilo': 'src/contra-marcos.css' },
  format: 'iife',
  outdir: join(DIST, 'assets'),
  entryNames: '[name]-[hash]',
});
const app = await build({
  ...comunes,
  entryPoints: { app: 'src/main.tsx' },
  format: 'esm',
  outdir: join(DIST, 'assets'),
  entryNames: '[name]-[hash]',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  define: { __RUTA_WORKER__: JSON.stringify(rutaWorker) },
});
const buscar = (resultado, patron) => {
  const encontrados = salidas(resultado).filter((f) => patron.test(f));
  if (encontrados.length !== 1) throw new Error(`se esperaba un archivo ${patron} y hay ${encontrados.length}`);
  return rutaSegura(ruta(encontrados[0]));
};
const rutas = {
  CONTRA_JS: buscar(contraMarcos, /contra-marcos-[A-Z0-9]+\.js$/i),
  CONTRA_CSS: buscar(contraMarcos, /contra-marcos-estilo-[A-Z0-9]+\.css$/i),
  JS: buscar(app, /app-[A-Z0-9]+\.js$/i),
  CSS: buscar(app, /app-[A-Z0-9]+\.css$/i),
};

// 3. Íconos, manifiesto y licencias.
mkdirSync(join(DIST, 'iconos'));
writeFileSync(join(DIST, 'iconos', '192.png'), png(192));
writeFileSync(join(DIST, 'iconos', '512.png'), png(512));
writeFileSync(join(DIST, 'iconos', '512-adaptable.png'), png(512));
const manifiesto = {
  id: '/',
  start_url: '/',
  scope: '/',
  name: nombres.nombre,
  short_name: nombres.nombreCorto,
  description: nombres.descripcion,
  lang: 'es',
  display: 'standalone',
  background_color: COLOR_FONDO,
  theme_color: COLOR_FONDO,
  icons: [
    { src: '/iconos/192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/iconos/512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/iconos/512-adaptable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};
writeFileSync(join(DIST, 'manifest.webmanifest'), `${JSON.stringify(manifiesto, null, 2)}\n`);
// Preact es MIT y trae su LICENSE. @sqlite.org/sqlite-wasm es Apache-2.0 y no trae el texto de la
// licencia; se toma el texto estándar de Apache-2.0 del LICENSE.txt de TypeScript, que es esa licencia.
const versionPreact = JSON.parse(readFileSync('node_modules/preact/package.json', 'utf8')).version;
const apache = readFileSync('node_modules/typescript/LICENSE.txt', 'utf8');
if (!apache.includes('Apache License') || !apache.includes('Version 2.0, January 2004')) throw new Error('el texto de Apache-2.0 no es el esperado');
writeFileSync(join(DIST, 'licencias.txt'), [
  'Esta app incluye software de terceros con estas licencias.',
  '',
  `== preact ${versionPreact} (MIT) ==`,
  '',
  readFileSync('node_modules/preact/LICENSE', 'utf8').trim(),
  '',
  `== @sqlite.org/sqlite-wasm ${versionSqlite} (Apache-2.0). SQLite es de dominio público. ==`,
  '',
  apache.trim(),
  '',
].join('\n'));

// 4. La versión: huella de todo lo compilado hasta aquí y de las plantillas.
const politica = leerPolitica(readFileSync('seguridad/politica-contenido.txt', 'utf8'));
const plantillaIndex = readFileSync('src/index.html', 'utf8');
const plantillaPrivacidad = readFileSync('src/privacidad.html', 'utf8');
const archivos = (carpeta) => readdirSync(carpeta, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort();
const huellaContenido = createHash('sha256');
for (const archivo of archivos(DIST)) huellaContenido.update(`${ruta(archivo)}\0${sha256(readFileSync(archivo))}\n`);
huellaContenido.update(`${plantillaIndex}\0${plantillaPrivacidad}\0${politica.join(';')}`);
const version = huellaContenido.digest('hex').slice(0, 12);

// 5. HTML y service worker.
const valoresHtml = { POLITICA: metaPolitica(politica), TITULO: textoSeguro(nombres.nombre), CONTRA_JS: rutas.CONTRA_JS, CONTRA_CSS: rutas.CONTRA_CSS };
writeFileSync(join(DIST, 'index.html'), reemplazarMarcadores(plantillaIndex, { ...valoresHtml, VERSION: version, JS: rutas.JS, CSS: rutas.CSS }));
writeFileSync(join(DIST, 'privacidad.html'), reemplazarMarcadores(plantillaPrivacidad, { ...valoresHtml, CSS: rutas.CSS }));
const precarga = listaDePrecarga(['/', ...archivos(DIST).map(ruta).filter((r) => r !== '/index.html')]);
await build({
  ...comunes,
  entryPoints: ['src/trabajadores/sw.ts'],
  format: 'iife',
  outfile: join(DIST, 'sw.js'),
  define: { __VERSION__: JSON.stringify(version), __PRECARGA__: JSON.stringify(precarga) },
});

// 6. Revisiones.
const errores = [];
for (const html of ['index.html', 'privacidad.html']) {
  for (const e of revisarHtml(readFileSync(join(DIST, html), 'utf8'), politica)) errores.push(`${html}: ${e}`);
}
for (const archivo of archivos(DIST).filter((f) => f.endsWith('.js'))) {
  const r = ruta(archivo);
  const esWorker = r === '/sw.js' || r === rutaWorker;
  for (const e of revisarScript(readFileSync(archivo, 'utf8'), { esWorker })) errores.push(`${r}: ${e}`);
}
errores.push(...revisarEstructura(archivos(DIST).map(ruta), { versionSqlite, rutaWorker }));
if (errores.length) {
  console.error(`Compilación rechazada (${errores.length}); dist quedó vacía:\n- ${errores.join('\n- ')}`);
  process.exit(1);
}

// Resumen: tamaños (C6) y huella de dist, para comparar dos compilaciones.
const wasm = readFileSync(join(carpetaSqlite, 'sqlite3.wasm'));
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const tamanos = (nombre, datos) => `${nombre}: ${kb(datos.length)}, gzip ${kb(gzipSync(datos, { level: 9 }).length)}, brotli ${kb(brotliCompressSync(datos).length)}`;
const huellaDist = createHash('sha256');
for (const archivo of archivos(DIST)) huellaDist.update(`${ruta(archivo)}\0${sha256(readFileSync(archivo))}\n`);
console.log([
  `Compilación aceptada. Versión ${version}; ${archivos(DIST).length} archivos; ${precarga.length} en la precarga.`,
  tamanos('sqlite3.wasm', wasm),
  tamanos(`worker ${rutaWorker}`, readFileSync(join(DIST, rutaWorker))),
  tamanos(`app ${rutas.JS}`, readFileSync(join(DIST, rutas.JS))),
  `Huella de dist: ${huellaDist.digest('hex')}`,
].join('\n'));
