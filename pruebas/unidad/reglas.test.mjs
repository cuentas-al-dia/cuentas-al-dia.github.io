// Pruebas de scripts/reglas.mjs: cada regla con su caso que falla a propósito (pruebas/reglas/casos/),
// un caso correcto que pasa, y el código real de src/ y scripts/ sin faltas.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const reglas = (...rutas) => spawnSync(process.execPath, ['scripts/reglas.mjs', ...rutas], { encoding: 'utf8' });
const CASOS = 'pruebas/reglas/casos';

const QUE_FALLAN = {
  'src/html-propiedad.ts': 'html',
  'src/html-texto.ts': 'html',
  'src/html-clave.ts': 'html',
  'src/document-write.ts': 'html',
  'src/eval.ts': 'eval',
  'src/funcion.ts': 'eval',
  'src/temporizador.ts': 'eval',
  'src/jsx-dangerously.tsx': 'jsx',
  'src/jsx-style.tsx': 'jsx',
  'src/jsx-url.tsx': 'jsx',
  'src/jsx-etiqueta.tsx': 'jsx',
  'src/jsx-esparcido.tsx': 'jsx',
  'src/importacion.ts': 'importacion',
  'src/importacion-dinamica.ts': 'importacion',
  'src/extension.txt': 'extension',
  'src/analisis.ts': 'analisis',
  'src/motor/fecha-local.ts': 'motor',
  'src/motor/fecha-texto.ts': 'motor',
  'src/motor/date-parse.ts': 'motor',
  'scripts/importacion.mjs': 'importacion',
};

for (const [caso, regla] of Object.entries(QUE_FALLAN)) {
  test(`la regla ${regla} rechaza ${caso}`, () => {
    const r = reglas(`${CASOS}/${caso}`);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, new RegExp(`REGLA ${regla} · `));
  });
}

test('un archivo correcto pasa', () => {
  const r = reglas(`${CASOS}/src/correcto.tsx`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('el código de src/ y scripts/ no tiene faltas', () => {
  const r = reglas();
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
