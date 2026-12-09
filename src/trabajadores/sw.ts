// Service worker propio (01-arquitectura.md §3; 03-herramientas.md §4, regla 6).
// - Precarga su lista con cache: 'reload', que salta la caché HTTP: un sqlite3.wasm viejo no se
//   mezcla con un worker nuevo.
// - Solo responde los GET del mismo origen que están en su lista; lo demás va a la red, sin caché.
// - Sin skipWaiting() automático: la versión nueva espera el botón "Actualizar".
const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `app-${__VERSION__}`;
const PRECARGA: ReadonlySet<string> = new Set(__PRECARGA__);

sw.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll([...PRECARGA].map((ruta) => new Request(ruta, { cache: 'reload' })))),
  );
});

sw.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys().then((nombres) => Promise.all(nombres.filter((n) => n !== CACHE).map((n) => caches.delete(n)))),
  );
});

sw.addEventListener('message', (evento) => {
  const dato: unknown = evento.data;
  if (typeof dato === 'object' && dato !== null && (dato as { tipo?: unknown }).tipo === 'activar') {
    evento.waitUntil(sw.skipWaiting());
  }
});

sw.addEventListener('fetch', (evento) => {
  const pedido = evento.request;
  if (pedido.method !== 'GET') return;
  const url = new URL(pedido.url);
  if (url.origin !== sw.location.origin || !PRECARGA.has(url.pathname)) return;
  evento.respondWith(
    caches.open(CACHE).then((cache) => cache.match(url.pathname)).then((respuesta) => respuesta ?? fetch(pedido)),
  );
});
