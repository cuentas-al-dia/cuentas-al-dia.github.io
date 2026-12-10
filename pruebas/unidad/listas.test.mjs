// Pruebas de scripts/listas.mjs: los patrones de las listas y el registro de revisiones de las rutas
// sensibles, con un caso que pasa y un caso que falla por cada error.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { aRegex, cambiosSensibles, esSensible, leerPatrones, REGISTRO, revisarRegistro } from '../../scripts/listas.mjs';

const H = (c) => c.repeat(64);
const sensibles = leerPatrones('# comentario\nscripts/**\n.github/**\nseguridad/**\n');
const archivos = [
  { ruta: 'scripts/a.mjs', sha256: H('a') },
  { ruta: '.github/workflows/ci.yml', sha256: H('b') },
  { ruta: 'seguridad/rutas-sensibles.txt', sha256: H('c') },
  { ruta: REGISTRO, sha256: H('d') },
  { ruta: 'src/app.tsx', sha256: undefined },
];
const bueno = () => ({
  nota: 'registro de prueba',
  revisiones: { r1: 'revisión de prueba' },
  archivos: {
    'scripts/a.mjs': { sha256: H('a'), revision: 'r1' },
    '.github/workflows/ci.yml': { sha256: H('b'), revision: 'r1' },
    'seguridad/rutas-sensibles.txt': { sha256: H('c'), revision: 'r1' },
  },
});

test('aRegex: * sin barras, ** con cualquier número de carpetas', () => {
  assert.ok(aRegex('src/*.ts').test('src/a.ts'));
  assert.ok(!aRegex('src/*.ts').test('src/b/a.ts'));
  assert.ok(aRegex('pruebas/**').test('pruebas/a/b/c.mjs'));
  assert.ok(aRegex('pruebas/reglas/casos/**/*.ts').test('pruebas/reglas/casos/a.ts'));
  assert.ok(aRegex('pruebas/reglas/casos/**/*.ts').test('pruebas/reglas/casos/src/motor/a.ts'));
  assert.ok(!aRegex('.npmrc').test('xnpmrc'));
});

test('el registro completo pasa, y el registro no se registra a sí mismo', () => {
  assert.deepEqual(revisarRegistro(archivos, sensibles, bueno()), []);
});

test('falla cada error del registro', () => {
  const casos = {
    'ruta sensible sin revisión registrada': (r) => { delete r.archivos['scripts/a.mjs']; },
    'cambió desde su revisión registrada': (r) => { r.archivos['scripts/a.mjs'].sha256 = H('e'); },
    'está en el registro, pero no en el commit': (r) => { r.archivos['scripts/viejo.mjs'] = { sha256: H('a'), revision: 'r1' }; },
    'está en el registro, pero no es una ruta sensible': (r) => { r.archivos['src/app.tsx'] = { sha256: H('a'), revision: 'r1' }; },
    'la revisión r2 no está en "revisiones"': (r) => { r.archivos['scripts/a.mjs'].revision = 'r2'; },
    'sha256 no válido': (r) => { r.archivos['scripts/a.mjs'].sha256 = 'ABC'; },
    'la entrada lleva solo sha256 y revision': (r) => { r.archivos['scripts/a.mjs'].nota = 'x'; },
    'la revisión r1 no dice cuál es': (r) => { r.revisiones.r1 = ' '; },
    'el registro no tiene "revisiones" y "archivos"': (r) => { delete r.revisiones; },
  };
  for (const [esperado, cambiar] of Object.entries(casos)) {
    const r = bueno();
    cambiar(r);
    const errores = revisarRegistro(archivos, sensibles, r);
    assert.ok(errores.some((e) => e.includes(esperado)), `${esperado}: ${errores.join(' | ')}`);
  }
  assert.deepEqual(revisarRegistro(archivos, sensibles, []), ['el registro no es un objeto']);
});

test('una ruta con nombre de propiedad de Object no engaña al registro', () => {
  const r = bueno();
  const conProto = [...archivos, { ruta: 'scripts/__proto__', sha256: H('f') }, { ruta: 'scripts/constructor', sha256: H('f') }];
  const errores = revisarRegistro(conProto, sensibles, r);
  assert.ok(errores.includes('scripts/__proto__: ruta sensible sin revisión registrada'));
  assert.ok(errores.includes('scripts/constructor: ruta sensible sin revisión registrada'));
});

test('el mínimo fijo es sensible aunque la lista del commit lo quite (EE-5, punto 1)', () => {
  for (const ruta of ['.github/workflows/ci.yml', 'scripts/x.mjs', 'seguridad/rutas-sensibles.txt', '.npmrc', 'package.json',
    'package-lock.json', 'compose.yaml', 'entorno/Dockerfile']) {
    assert.ok(esSensible(ruta, []), ruta);
  }
  assert.ok(!esSensible(REGISTRO, []));
  assert.ok(!esSensible('src/app.tsx', []));
  assert.ok(esSensible('src/app.tsx', leerPatrones('src/*.tsx')));
  // Un commit que vacía su lista y cambia un flujo sin registrarlo no pasa.
  const errores = revisarRegistro([{ ruta: '.github/workflows/ci.yml', sha256: H('b') }], [], { revisiones: {}, archivos: {} });
  assert.deepEqual(errores, ['.github/workflows/ci.yml: ruta sensible sin revisión registrada']);
});

test('cambiosSensibles: solo las sensibles, en orden y sin repetir, con su revisión o "borrada" (EE-5, punto 4)', () => {
  const registro = bueno();
  const presentes = new Set(archivos.map((a) => a.ruta).concat('package.json'));
  const cambiadas = ['src/app.tsx', 'scripts/a.mjs', 'package.json', 'scripts/viejo.mjs', REGISTRO, 'scripts/a.mjs', '.github/workflows/ci.yml'];
  assert.deepEqual(cambiosSensibles(cambiadas, sensibles, registro, presentes), [
    { ruta: '.github/workflows/ci.yml', revision: 'r1' },
    { ruta: 'package.json', revision: null },
    { ruta: 'scripts/a.mjs', revision: 'r1' },
    { ruta: 'scripts/viejo.mjs', revision: 'borrada' },
  ]);
  assert.deepEqual(cambiosSensibles(['scripts/__proto__'], sensibles, registro, new Set(['scripts/__proto__'])), [{ ruta: 'scripts/__proto__', revision: null }]);
  assert.deepEqual(cambiosSensibles(['scripts/a.mjs'], sensibles, null, new Set(['scripts/a.mjs'])), [{ ruta: 'scripts/a.mjs', revision: null }]);
});

test('el registro real tiene la forma esperada', () => {
  const real = JSON.parse(readFileSync(REGISTRO, 'utf8'));
  assert.equal(typeof real.nota, 'string');
  assert.ok(Object.keys(real.revisiones).length > 0);
});
