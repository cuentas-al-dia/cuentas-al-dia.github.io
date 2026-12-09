// Pruebas de scripts/revisiones.mjs: cada revisión de lo compilado con un caso que pasa y casos que fallan.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  leerPolitica, listaDePrecarga, metaPolitica, reemplazarMarcadores, revisarHtml, revisarScript, rutaSegura, textoSeguro,
} from '../../scripts/revisiones.mjs';

const politica = leerPolitica(readFileSync('seguridad/politica-contenido.txt', 'utf8'));
const html = (cabeza, cuerpo = '') => `<!DOCTYPE html><html><head>\n${cabeza}\n</head><body>${cuerpo}</body></html>`;
const bueno = html(`${metaPolitica(politica)}<meta charset="utf-8"><script src="/assets/a.js"></script><script type="module" src="/assets/b.js"></script>`);

test('la política aprobada trae las directivas de 01 §5.1', () => {
  assert.ok(politica.includes("default-src 'none'"));
  assert.ok(politica.includes('trusted-types app'));
  assert.ok(politica.includes("require-trusted-types-for 'script'"));
  assert.ok(!politica.some((d) => d.includes('unsafe')));
});

test('leerPolitica rechaza una directiva con comillas dobles o marcado', () => {
  assert.throws(() => leerPolitica('default-src "none"'));
  assert.throws(() => leerPolitica("script-src 'self'>"));
  assert.throws(() => leerPolitica('# solo un comentario'));
});

test('revisarHtml acepta un HTML correcto', () => {
  assert.deepEqual(revisarHtml(bueno, politica), []);
});

test('revisarHtml falla con cada cosa en línea o con la política fuera de lugar', () => {
  const casos = {
    'script sin src': html(`${metaPolitica(politica)}<script>alert(1)</script>`),
    'script con src y contenido': html(`${metaPolitica(politica)}<script src="/a.js">x</script>`),
    'script de otro origen': html(`${metaPolitica(politica)}<script src="https://otro.example/a.js"></script>`),
    'etiqueta style': html(`${metaPolitica(politica)}<style>p{}</style>`),
    'atributo style': html(metaPolitica(politica), '<p style="color:red">x</p>'),
    'atributo de evento': html(metaPolitica(politica), '<img src="/a.png" onerror="x()">'),
    'javascript:': html(metaPolitica(politica), '<a href="javascript:x()">x</a>'),
    'política después de otro elemento': html(`<meta charset="utf-8">${metaPolitica(politica)}`),
    'política distinta': html(metaPolitica(politica.slice(1))),
    'dos políticas': html(`${metaPolitica(politica)}${metaPolitica(politica)}`),
  };
  for (const [nombre, caso] of Object.entries(casos)) {
    assert.ok(revisarHtml(caso, politica).length > 0, `debería fallar: ${nombre}`);
  }
});

test('reemplazarMarcadores falla si un marcador falta, se repite o sobra', () => {
  assert.equal(reemplazarMarcadores('a {{X}} b', { X: '1' }), 'a 1 b');
  assert.equal(reemplazarMarcadores('{{X}}', { X: '$&$1' }), '$&$1');
  assert.throws(() => reemplazarMarcadores('a b', { X: '1' }), /aparece 0 veces/);
  assert.throws(() => reemplazarMarcadores('{{X}} {{X}}', { X: '1' }), /aparece 2 veces/);
  assert.throws(() => reemplazarMarcadores('{{X}} {{Y}}', { X: '1' }), /sin reemplazar/);
});

test('rutaSegura y textoSeguro solo aceptan rutas propias y texto sin marcado', () => {
  assert.equal(rutaSegura('/'), '/');
  assert.equal(rutaSegura('/assets/app-AB12.js'), '/assets/app-AB12.js');
  for (const mala of ['assets/a.js', '/a b.js', '/a".js', '//otro/a.js', '/../a.js', 'https://x/a.js', '/a.js?x']) {
    assert.throws(() => rutaSegura(mala), `debería fallar: ${mala}`);
  }
  assert.equal(textoSeguro('Finanzas'), 'Finanzas');
  assert.throws(() => textoSeguro('<b>'));
});

test('revisarScript encuentra eval, new Function e importScripts', () => {
  assert.deepEqual(revisarScript('const a = x.evaluate(1); retrieval(2);', { esWorker: true }), []);
  assert.ok(revisarScript('eval("1")', { esWorker: false }).length);
  assert.ok(revisarScript('a;eval ("1")', { esWorker: false }).length);
  assert.ok(revisarScript('new Function("return 1")', { esWorker: false }).length);
  assert.ok(revisarScript('importScripts("https://x/a.js")', { esWorker: true }).length);
  assert.deepEqual(revisarScript('importScripts("x")', { esWorker: false }), []);
});

test('listaDePrecarga ordena, rechaza repetidos y no incluye sw.js', () => {
  assert.deepEqual(listaDePrecarga(['/b.js', '/', '/a.css']), ['/', '/a.css', '/b.js']);
  assert.throws(() => listaDePrecarga(['/a.js', '/a.js']), /repetidas/);
  assert.throws(() => listaDePrecarga(['/sw.js']), /sw\.js/);
  assert.throws(() => listaDePrecarga(['https://otro/a.js']));
});
