// Servidor estático propio para dist, sin dependencias (03-herramientas.md §3, servicio servir).
// Corre en el contenedor y escucha en el puerto 8080 del contenedor; compose.yaml lo publica
// solo en 127.0.0.1 del PC. En la CI lo arrancan las pruebas en Chromium. Solo GET y HEAD, solo
// archivos dentro de dist y sin caché.
import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// dist junto a scripts/: /app/dist en el contenedor y la carpeta del repositorio en la CI.
const RAIZ = await realpath(fileURLToPath(new URL('../dist', import.meta.url)));
const PUERTO = 8080;
const HOSTS = new Set([`127.0.0.1:${PUERTO}`, `localhost:${PUERTO}`]);
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

createServer(async (peticion, respuesta) => {
  // Contra el cambio de DNS hacia 127.0.0.1 desde otro sitio: solo los nombres locales.
  if (!HOSTS.has(peticion.headers.host ?? '')) return respuesta.writeHead(403).end();
  if (peticion.method !== 'GET' && peticion.method !== 'HEAD') return respuesta.writeHead(405, { allow: 'GET, HEAD' }).end();
  let ruta;
  try {
    ruta = decodeURIComponent(new URL(peticion.url, 'http://localhost').pathname);
  } catch {
    return respuesta.writeHead(400).end();
  }
  if (ruta.endsWith('/')) ruta += 'index.html';
  const archivo = normalize(join(RAIZ, ruta));
  if (!archivo.startsWith(RAIZ + sep)) return respuesta.writeHead(404).end();
  try {
    // Un enlace dentro de dist no sirve archivos de fuera: se compara la ruta real (revisión EC-12).
    const real = await realpath(archivo);
    if (!real.startsWith(RAIZ + sep)) return respuesta.writeHead(404).end();
    const datos = await readFile(real);
    respuesta.writeHead(200, {
      'content-type': TIPOS[extname(archivo)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    respuesta.end(peticion.method === 'HEAD' ? undefined : datos);
  } catch {
    respuesta.writeHead(404).end();
  }
}).listen(PUERTO, '0.0.0.0', () => console.log(`Sirviendo dist en http://127.0.0.1:${PUERTO}/`));
