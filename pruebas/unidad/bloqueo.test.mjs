// Pruebas de las excepciones a la edad mínima de scripts/revisar-bloqueo.mjs (revisión I0-11): una
// entrada válida quita solo la edad, y cada entrada mal formada, vencida, ajena o con una revisión
// que no está en el registro hace fallar (EE-5). Además, el script corre cuando se llama como
// programa (EE-6). Importarlo aquí no lo corre: si corriera, buscaría el registro de npm sin red y
// todo este archivo fallaría.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { revisarExcepciones } from '../../scripts/revisar-bloqueo.mjs';

const DIA = 24 * 60 * 60 * 1000;
const REVISIONES = { 'aviso-1': 'revisión de prueba' };
const INTEGRITY = `sha512-${'A'.repeat(86)}==`;
const entradas = [{ nombre: '@scope/paquete', version: '1.2.3', integrity: INTEGRITY }];
const publicada = Date.parse('2026-12-01T10:00:00Z');
const valida = () => ({
  paquete: '@scope/paquete',
  version: '1.2.3',
  integrity: INTEGRITY,
  aviso: 'GHSA-abcd-efgh-2345',
  publicada: '2026-12-01T10:00:00Z',
  vence: '2026-12-04T10:00:00Z',
  revision: 'aviso-1',
});
const datos = (...excepciones) => ({ nota: 'prueba', excepciones });

test('una excepción válida exime solo esa versión, con su fecha de publicación', () => {
  const r = revisarExcepciones(datos(valida()), entradas, publicada + DIA, REVISIONES);
  assert.deepEqual(r.errores, []);
  assert.deepEqual([...r.exentas], [['@scope/paquete@1.2.3', publicada]]);
});

test('el archivo real de excepciones es válido con el registro real', () => {
  const real = JSON.parse(readFileSync('seguridad/excepciones-edad.json', 'utf8'));
  const { revisiones } = JSON.parse(readFileSync('seguridad/revisiones.json', 'utf8'));
  assert.deepEqual(revisarExcepciones(real, entradas, Date.now(), revisiones).errores, []);
});

test('sin el registro de revisiones, ninguna excepción vale', () => {
  for (const revisiones of [null, undefined, [], 'aviso-1']) {
    const r = revisarExcepciones(datos(valida()), entradas, publicada + DIA, revisiones);
    assert.ok(r.errores.some((e) => e.includes('no tiene el objeto "revisiones"')), String(revisiones));
    assert.equal(r.exentas.size, 0);
  }
});

test('corre como programa: un archivo de bloqueo que no es la versión 3 sale con 1, sin red', () => {
  const r = spawnSync(process.execPath, ['scripts/revisar-bloqueo.mjs', 'seguridad/excepciones-edad.json'], { encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /Archivo de bloqueo rechazado \(1\):\n- lockfileVersion es undefined, se espera 3/);
});

test('falla cada excepción mal formada, vencida o que no coincide', () => {
  const casos = {
    vencida: [{}, publicada + 4 * DIA],
    'vence más de 3 días después': [{ vence: '2026-12-05T10:00:00Z' }],
    'no coincide con el archivo de bloqueo': [{ integrity: `sha512-${'B'.repeat(86)}==` }],
    'no coincide con el archivo de bloqueo ': [{ version: '1.2.4' }],
    'aviso no válido': [{ aviso: 'pendiente' }],
    'fecha no válida': [{ publicada: '1 de diciembre' }],
    'lleva exactamente': [{ extra: 'x' }],
    'la revisión revision-seguridad-aviso.md no está en "revisiones"': [{ revision: 'revision-seguridad-aviso.md' }],
    'la revisión __proto__ no está en "revisiones"': [{ revision: '__proto__' }],
  };
  for (const [esperado, [cambio, ahora = publicada + DIA]] of Object.entries(casos)) {
    const r = revisarExcepciones(datos({ ...valida(), ...cambio }), entradas, ahora, REVISIONES);
    assert.ok(r.errores.some((e) => e.includes(esperado.trim())), `${esperado}: ${r.errores.join(' | ')}`);
    assert.equal(r.exentas.size, 0, esperado);
  }
  assert.ok(revisarExcepciones({ excepciones: {} }, entradas, publicada, REVISIONES).errores.length);
  assert.ok(revisarExcepciones(datos(valida(), valida()), entradas, publicada + DIA, REVISIONES).errores.some((e) => e.includes('repetida')));
});
