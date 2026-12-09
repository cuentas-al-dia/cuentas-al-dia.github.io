// Pruebas de la app vacía en Chromium (06-plan-etapa-d.md, paso 8; definición de terminado de I0).
// Cada prueba usa un contexto nuevo: almacenamiento, service worker y base empiezan vacíos.
import { expect, test } from '@playwright/test';
import { readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// dist de la app, en el contenedor (/app/dist) y en la CI. Lo que estas pruebas escriben ahí lo
// restauran al final, y dist-intacta.mjs falla si algo quedó distinto (revisión ED-4).
const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));
const SW = `${DIST}sw.js`;
const ESPERA_BASE = { timeout: 20_000 };

// Violaciones de la política (evento securitypolicyviolation) y la consola de las páginas y de los
// workers: el de SQLite y el service worker no tienen política propia (revisión ED-2, punto 3).
test.beforeEach(async ({ context }, info) => {
  info.errores = [];
  info.advertencias = [];
  const escuchar = (origen) => (m) => {
    if (m.type() === 'error') info.errores.push(`${origen}: ${m.text()}`);
    if (m.type() === 'warning') info.advertencias.push(`${origen}: ${m.text()}`);
  };
  const vigilarPagina = (pagina) => pagina.on('worker', (w) => w.on('console', escuchar(`worker ${w.url()}`)));
  context.pages().forEach(vigilarPagina);
  context.on('page', vigilarPagina);
  context.on('serviceworker', (w) => w.on('console', escuchar(`service worker ${w.url()}`)));
  context.on('console', escuchar('página'));
  context.on('weberror', (e) => info.errores.push(`página: ${String(e.error())}`));
  await context.addInitScript(() => {
    globalThis.__violaciones = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      globalThis.__violaciones.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
});

const violaciones = (page) => page.evaluate(() => globalThis.__violaciones);
const base = (page) => page.locator('#base');
const abierta = (page) => expect(base(page)).toHaveAttribute('data-estado', 'abierta', ESPERA_BASE);

test('abre sin violaciones y muestra la versión, el almacenamiento y la base (C7 sin Google)', async ({ page }, info) => {
  await page.goto('/');
  await abierta(page);
  await expect(base(page)).toHaveAttribute('data-aperturas', '1');
  const version = await page.locator('meta[name="version-app"]').getAttribute('content');
  expect(version).toMatch(/^[0-9a-f]{12}$/);
  await expect(page.locator('#version')).toHaveText(version);
  await expect(page.locator('#almacenamiento')).not.toHaveAttribute('data-estado', 'pidiendo');
  await page.evaluate(() => navigator.serviceWorker.ready);
  expect(await violaciones(page)).toEqual([]);
  expect(info.errores).toEqual([]);
  console.log(`Advertencias de la consola (${info.advertencias.length}): ${JSON.stringify(info.advertencias)}`);
});

test('C6: el worker compila sqlite3.wasm desde su propia carpeta, sin wasm-unsafe-eval', async ({ page, context }) => {
  const pedidos = [];
  context.on('request', (r) => pedidos.push(new URL(r.url()).pathname));
  await page.goto('/');
  await abierta(page);
  const worker = pedidos.find((p) => /^\/assets\/sqlite-[^/]+\/sqlite-[A-Z0-9]+\.js$/i.test(p));
  const wasm = pedidos.find((p) => p.endsWith('/sqlite3.wasm'));
  expect(worker, pedidos.join('\n')).toBeTruthy();
  expect(wasm, pedidos.join('\n')).toBeTruthy();
  expect(wasm.slice(0, wasm.lastIndexOf('/'))).toBe(worker.slice(0, worker.lastIndexOf('/')));
  const politica = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(politica).not.toContain('wasm-unsafe-eval');
});

test('lo guardado sobrevive a recargar', async ({ page }) => {
  await page.goto('/');
  await abierta(page);
  await expect(base(page)).toHaveAttribute('data-aperturas', '1');
  await page.reload();
  await abierta(page);
  await expect(base(page)).toHaveAttribute('data-aperturas', '2');
});

test('una sola ventana abre la base; la otra avisa y abre sola cuando la primera se cierra', async ({ context }) => {
  const primera = await context.newPage();
  await primera.goto('/');
  await abierta(primera);
  const segunda = await context.newPage();
  await segunda.goto('/');
  await expect(base(segunda)).toHaveAttribute('data-estado', 'otra-ventana', ESPERA_BASE);
  await primera.close();
  await abierta(segunda);
  await expect(base(segunda)).toHaveAttribute('data-aperturas', '2');
});

test('sin conexión, después de la primera carga, la app abre', async ({ page, context }) => {
  await page.goto('/');
  await abierta(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.locator('h1')).toBeVisible();
    await abierta(page);
  } finally {
    await context.setOffline(false);
  }
});

test('dentro de un marco de otro origen no se muestra, no abre la base y no registra el service worker', async ({ page, context }) => {
  const pedidos = [];
  context.on('request', (r) => pedidos.push(r.url()));
  // La página de afuera la sirve el servidor real como localhost: otro origen, pero local. Una página
  // inventada por Playwright cuenta como pública, y Chrome no deja abrir 127.0.0.1 dentro de ella.
  const ajena = `${DIST}marco-ajeno.html`;
  writeFileSync(ajena, '<!DOCTYPE html><iframe src="http://127.0.0.1:8080/" width="400" height="300"></iframe>');
  try {
    await page.goto('http://localhost:8080/marco-ajeno.html');
    const marco = await (await page.locator('iframe').elementHandle()).contentFrame();
    await marco.waitForLoadState('load');
    await page.waitForTimeout(2_000);
    expect(marco.url()).toBe('http://127.0.0.1:8080/');
    await expect(marco.locator('meta[name="version-app"]')).toHaveCount(1);
    expect(await marco.evaluate(() => getComputedStyle(document.documentElement).display)).toBe('none');
    expect(await marco.evaluate(() => document.getElementById('app')?.childElementCount)).toBe(0);
    expect(await marco.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length))).toBe(0);
    expect(pedidos.filter((u) => /\/sw\.js$|\/sqlite/.test(u))).toEqual([]);
  } finally {
    unlinkSync(ajena);
  }
});

test('una versión nueva muestra el aviso con botón y no se activa sola', async ({ page }) => {
  const original = readFileSync(SW);
  try {
    await page.goto('/');
    await abierta(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await abierta(page);
    expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    writeFileSync(SW, Buffer.concat([original, Buffer.from('\n// versión de prueba\n')]));
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await expect(page.locator('#actualizar')).toBeVisible(ESPERA_BASE);
    await page.waitForTimeout(1_000);
    expect(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting))).toBe(true);
    await Promise.all([page.waitForEvent('load'), page.locator('#actualizar').click()]);
    await abierta(page);
    await expect(page.locator('#actualizar')).toHaveCount(0);
  } finally {
    writeFileSync(SW, original);
  }
});

test('C7: qué hace style-src con style.cssText y con el atributo style (medición)', async ({ page }) => {
  await page.goto('/');
  await abierta(page);
  const r = await page.evaluate(() => {
    const conCssText = document.createElement('p');
    document.body.append(conCssText);
    conCssText.style.cssText = 'outline-width: 7px; outline-style: solid';
    const conAtributo = document.createElement('p');
    document.body.append(conAtributo);
    conAtributo.setAttribute('style', 'outline-width: 9px; outline-style: solid');
    return { cssText: getComputedStyle(conCssText).outlineWidth, atributo: getComputedStyle(conAtributo).outlineWidth };
  });
  await page.waitForTimeout(300);
  const vistas = await violaciones(page);
  console.log(`C7 · style.cssText: ${r.cssText}; setAttribute('style'): ${r.atributo}; violaciones: ${JSON.stringify(vistas)}`);
  expect(r.atributo).not.toBe('9px');
  // Control positivo: el oyente de violaciones sí capta una cuando la hay (revisión ED-2, punto 2).
  expect(vistas.some((v) => v.startsWith('style-src-attr'))).toBe(true);
});

test('Trusted Types está activo: sin la política app, cada sumidero falla', async ({ page }) => {
  await page.goto('/');
  await abierta(page);
  const r = await page.evaluate(async () => {
    const intentar = async (f) => {
      try {
        await f();
        return 'pasó';
      } catch (e) {
        return e.name;
      }
    };
    return {
      worker: await intentar(() => new Worker('/sw.js')),
      registrar: await intentar(() => navigator.serviceWorker.register('/sw.js')),
      html: await intentar(() => { document.body.insertAdjacentHTML('beforeend', '<b>x</b>'); }),
      script: await intentar(() => { document.createElement('script').src = '/sw.js'; }),
      otraPolitica: await intentar(() => trustedTypes.createPolicy('otra', { createHTML: (s) => s })),
      segundaApp: await intentar(() => trustedTypes.createPolicy('app', { createHTML: (s) => s })),
    };
  });
  await page.waitForTimeout(300);
  const vistas = await violaciones(page);
  console.log(`Trusted Types · ${JSON.stringify(r)}; violaciones: ${JSON.stringify(vistas)}`);
  for (const [sumidero, resultado] of Object.entries(r)) expect(resultado, sumidero).not.toBe('pasó');
  expect(vistas.some((v) => v.startsWith('require-trusted-types-for'))).toBe(true);
});

test('la política de privacidad abre sin violaciones', async ({ page }, info) => {
  await page.goto('/privacidad.html');
  await expect(page.locator('h1')).toBeVisible();
  expect(await violaciones(page)).toEqual([]);
  expect(info.errores).toEqual([]);
});

test('el manifiesto y los íconos', async ({ request }) => {
  const manifiesto = await (await request.get('/manifest.webmanifest')).json();
  expect(manifiesto).toMatchObject({ id: '/', start_url: '/', scope: '/', display: 'standalone' });
  for (const icono of manifiesto.icons) {
    const r = await request.get(icono.src);
    expect(r.status()).toBe(200);
    expect(r.headers()['content-type']).toBe('image/png');
  }
});

test('servir: un enlace dentro de dist responde 404 (EC-12)', async ({ request }) => {
  const enlace = `${DIST}enlace-prueba`;
  symlinkSync('/etc/hostname', enlace);
  try {
    expect((await request.get('/enlace-prueba')).status()).toBe(404);
  } finally {
    unlinkSync(enlace);
  }
  expect((await request.get('/')).status()).toBe(200);
});
