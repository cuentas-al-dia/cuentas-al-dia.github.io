// Pruebas de scripts/revisar-flujos.mjs (regla 5): cada falla con su caso (pruebas/flujos/casos/),
// un caso correcto que pasa y los flujos reales de .github/workflows/ sin faltas.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { leerYaml } from '../../scripts/revisar-flujos.mjs';

const revisar = (...rutas) => spawnSync(process.execPath, ['scripts/revisar-flujos.mjs', ...rutas], { encoding: 'utf8' });
const CASOS = 'pruebas/flujos/casos';

const QUE_FALLAN = {
  'uses-etiqueta.yml': /acción no admitida o sin SHA completo: actions\/checkout@v7/,
  'uses-ajena.yml': /acción no admitida o sin SHA completo: otra\/accion@/,
  'permisos-arriba.yml': /arriba va permissions: \{\}/,
  'trabajo-sin-permisos.yml': /trabajo a: declara sus permissions/,
  'permiso-escritura.yml': /permiso no admitido: contents: write/,
  'checkout-credenciales.yml': /checkout lleva persist-credentials: false/,
  'version-node.yml': /setup-node lleva node-version: 24\.23\.0/,
  'disparador.yml': /disparador no admitido: pull_request_target/,
  'filtro-rutas.yml': /sin filtros de rutas/,
  'publicar-con-run.yml': /no tiene pasos run: y solo usa actions\/deploy-pages/,
  'publicar-sin-entorno.yml': /declara environment github-pages/,
  'publicar-desde-trabajo.yml': /corre solo con push a main/,
  'dos-publicadores.yml': /hay 2 trabajos que publican/,
  'entorno-ajeno.yml': /solo el trabajo que publica declara un entorno/,
  'ci-verde-incompleto.yml': /ci-verde depende de todos los demás trabajos \(a, b\), no de a/,
  'ci-verde-sin-prueba.yml': /ci-verde no exige el éxito de b/,
  'expresion-en-run.yml': /expresión no admitida en run: \$\{\{ github\.event/,
  'secreto.yml': /usa secretos o github\.token/,
  'trabajo-reutilizable-ajeno.yml': /uses de trabajo no admitido/,
  'yaml-ancla.yml': /línea 9: valor no admitido: &maquina/,
  'yaml-clave-repetida.yml': /línea 12: clave repetida: permissions/,
};

for (const [caso, esperado] of Object.entries(QUE_FALLAN)) {
  test(`falla: ${caso}`, () => {
    const r = revisar(`${CASOS}/${caso}`);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, esperado);
  });
}

test('el caso correcto pasa', () => {
  const r = revisar(`${CASOS}/correcto.yml`);
  assert.equal(r.status, 0, r.stderr);
});

test('cada caso de la carpeta está en la lista', () => {
  const enCarpeta = readdirSync(CASOS).filter((f) => f !== 'correcto.yml').sort();
  assert.deepEqual(enCarpeta, Object.keys(QUE_FALLAN).sort());
});

test('los flujos reales pasan, con ci-verde y un solo trabajo que publica', () => {
  const r = revisar();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /publica \.github\/workflows\/pages\.yml: publicar\./);
});

test('leerYaml: bloques de texto, listas en línea, comentarios y comillas', () => {
  const doc = leerYaml([
    'a: 1 # comentario',
    "b: 'x # y'",
    'c: [main, "otra"]',
    'd: |',
    '  uno',
    '  # sigue siendo texto',
    '',
    '    dos',
    'e:',
    '  - f: 1',
    '    g: 2',
    '  - h',
  ].join('\n'));
  assert.deepEqual(doc, { a: '1', b: 'x # y', c: ['main', 'otra'], d: 'uno\n# sigue siendo texto\n\n  dos\n', e: [{ f: '1', g: '2' }, 'h'] });
});

test('leerYaml falla con tabuladores, mapas en línea, alias y sangría inesperada', () => {
  assert.throws(() => leerYaml('a:\n\tb: 1'), /tabulador/);
  assert.throws(() => leerYaml('a: {b: 1}'), /valor no admitido/);
  assert.throws(() => leerYaml('a: *ancla'), /valor no admitido/);
  assert.throws(() => leerYaml('a: 1\n  b: 2'), /sangría inesperada/);
  assert.throws(() => leerYaml('a: !!str 1'), /valor no admitido/);
});
