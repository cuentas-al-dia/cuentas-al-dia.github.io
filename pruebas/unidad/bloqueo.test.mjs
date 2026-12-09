// Pruebas de las excepciones a la edad mínima de scripts/revisar-bloqueo.mjs (revisión I0-11): una
// entrada válida quita solo la edad, y cada entrada mal formada, vencida o ajena hace fallar.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { revisarExcepciones } from '../../scripts/revisar-bloqueo.mjs';

const DIA = 24 * 60 * 60 * 1000;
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
  revision: 'revision-seguridad-aviso.md',
});
const datos = (...excepciones) => ({ nota: 'prueba', excepciones });

test('una excepción válida exime solo esa versión, con su fecha de publicación', () => {
  const r = revisarExcepciones(datos(valida()), entradas, publicada + DIA);
  assert.deepEqual(r.errores, []);
  assert.deepEqual([...r.exentas], [['@scope/paquete@1.2.3', publicada]]);
});

test('el archivo real de excepciones es válido', () => {
  const real = JSON.parse(readFileSync('seguridad/excepciones-edad.json', 'utf8'));
  assert.deepEqual(revisarExcepciones(real, entradas, Date.now()).errores, []);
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
  };
  for (const [esperado, [cambio, ahora = publicada + DIA]] of Object.entries(casos)) {
    const r = revisarExcepciones(datos({ ...valida(), ...cambio }), entradas, ahora);
    assert.ok(r.errores.some((e) => e.includes(esperado.trim())), `${esperado}: ${r.errores.join(' | ')}`);
    assert.equal(r.exentas.size, 0, esperado);
  }
  assert.ok(revisarExcepciones({ excepciones: {} }, entradas, publicada).errores.length);
  assert.ok(revisarExcepciones(datos(valida(), valida()), entradas, publicada + DIA).errores.some((e) => e.includes('repetida')));
});
