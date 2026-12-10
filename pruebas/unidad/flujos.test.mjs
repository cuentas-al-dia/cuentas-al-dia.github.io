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
  'ci-verde-sin-prueba.yml': /ci-verde lleva un solo paso, solo con name y run/,
  'expresion-en-run.yml': /expresión no admitida: \$\{\{ github\.event\.head_commit\.message \}\}/,
  'secreto.yml': /expresión no admitida: \$\{\{ secrets\.CLAVE \}\}/,
  'trabajo-reutilizable-ajeno.yml': /uses de trabajo no admitido/,
  'yaml-ancla.yml': /línea 9: valor no admitido: &maquina/,
  'yaml-clave-repetida.yml': /línea 12: clave repetida: permissions/,
  // Revisión EE-3: el lector de YAML.
  'yaml-apostrofo.yml': /expresión no admitida: \$\{\{ github\.event\.head_commit\.message \}\}/,
  'yaml-nel.yml': /línea 17: carácter no admitido U\+0085 \(NEL\)/,
  'yaml-lista-anidada.yml': /línea 6: valor no admitido: - main/,
  // Revisiones EE-4 y ER-4: listas cerradas.
  'expresion-format.yml': /expresión no admitida: \$\{\{ format\('\{0\}', secrets\.CLAVE\) \}\}/,
  'expresion-tojson.yml': /expresión no admitida: \$\{\{ toJSON\(github\) \}\}/,
  'defaults-shell.yml': /arriba va defaults: run: shell: bash, y nada más/,
  'if-en-paso.yml': /trabajo a: paso 1: clave no admitida: if/,
  'if-en-trabajo.yml': /trabajo a: solo ci-verde lleva if/,
  'ci-verde-o-true.yml': /ci-verde lleva un solo paso, solo con name y run/,
  'accion-no-listada.yml': /acción no admitida o sin SHA completo: actions\/cache@/,
  'with-mayusculas.yml': /actions\/checkout no admite with: Persist-Credentials/,
  'deploy-artifact-name.yml': /actions\/deploy-pages no admite with: artifact_name/,
  'env-node-options.yml': /variable de entorno no admitida: NODE_OPTIONS/,
  'runs-on.yml': /trabajo a: runs-on va fijo en ubuntu-24\.04/,
  'cadena-publicacion.yml': /el flujo que publica va así/,
  'upload-fuera.yml': /trabajo a: actions\/upload-pages-artifact solo va en compilar, en el flujo que publica/,
  'disparador-dispatch.yml': /disparador no admitido: repository_dispatch/,
  'workflow-call-inputs.yml': /workflow_call solo lleva outputs/,
  'on-lista.yml': /on va como mapa, con push o workflow_call/,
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

test('leerYaml: el apóstrofo doble en comillas simples y los finales de línea de Windows (EE-3)', () => {
  assert.deepEqual(leerYaml("a: 'x'' # y'\r\nb: 'z' # comentario\r\n"), { a: "x' # y", b: 'z' });
  assert.throws(() => leerYaml("a: 'x'y'"), /valor no admitido/);
  assert.throws(() => leerYaml("a: 'x''"), /valor no admitido/);
});

test('leerYaml falla con caracteres de control, LS, PS, BOM y valores que empiezan como otra estructura (EE-3)', () => {
  assert.throws(() => leerYaml('a: 1\rb: 2'), /línea 1: carácter no admitido U\+000D \(retorno de carro\)/);
  assert.throws(() => leerYaml('a: 1\n# x\u2028b: 2'), /línea 2: carácter no admitido U\+2028/);
  assert.throws(() => leerYaml('a: 1\u2029'), /U\+2029/);
  assert.throws(() => leerYaml('\ufeffa: 1'), /U\+FEFF \(BOM\)/);
  assert.throws(() => leerYaml('a: x\u0000'), /U\+0000/);
  assert.throws(() => leerYaml('a: x\u007f'), /U\+007F/);
  assert.throws(() => leerYaml('a: - x'), /valor no admitido: - x/);
  assert.throws(() => leerYaml('a: ? x'), /valor no admitido: \? x/);
  assert.throws(() => leerYaml('a: -'), /valor no admitido: -/);
  assert.throws(() => leerYaml('a:\n  - - x'), /valor no admitido: - x/);
  assert.deepEqual(leerYaml('a: -1\nb: --x'), { a: '-1', b: '--x' });
});
