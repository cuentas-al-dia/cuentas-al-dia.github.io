// Prueba de pruebas/navegador/dist-intacta.mjs (revisión ED-4): las diferencias entre dos huellas de
// dist, con un caso que pasa y uno que falla por cada tipo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diferencias } from '../navegador/dist-intacta.mjs';

test('diferencias encuentra lo que cambió, falta o sobra en dist', () => {
  const antes = new Map([['index.html', 'a'], ['sw.js', 'b']]);
  assert.deepEqual(diferencias(antes, new Map(antes)), []);
  assert.deepEqual(diferencias(antes, new Map([['index.html', 'a'], ['sw.js', 'c']])), ['cambió sw.js']);
  assert.deepEqual(diferencias(antes, new Map([['index.html', 'a']])), ['falta sw.js']);
  assert.deepEqual(diferencias(antes, new Map([...antes, ['marco-ajeno.html', 'd']])), ['sobra marco-ajeno.html']);
});
