// Pruebas de src/confianza.ts, la política de Trusted Types "app" (revisión ED-2, punto 1):
// la lista cerrada acepta solo /sw.js y la ruta del worker, y la política solo crea direcciones de script.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const WORKER = '/assets/sqlite-3.54.1-build1/sqlite-ABC234.js';
const FUERA_DE_LA_LISTA = ['/sw.js?x', 'sw.js', '//otro/sw.js', 'https://otro/sw.js', '/assets/otro.js', '', '/SW.JS'];
globalThis.__RUTA_WORKER__ = WORKER;

// Cada prueba importa una instancia nueva del módulo, porque guarda la política creada.
let instancia = 0;
const cargar = () => import(`../../src/confianza.ts?instancia=${++instancia}`);

function fabricaFalsa() {
  const creadas = [];
  return {
    creadas,
    createPolicy(nombre, reglas) {
      creadas.push({ nombre, claves: Object.keys(reglas), reglas });
      return { createScriptURL: (entrada) => ({ confiable: reglas.createScriptURL(entrada) }) };
    },
  };
}

test('con Trusted Types: crea una sola política "app", solo con createScriptURL', async () => {
  const fabrica = fabricaFalsa();
  globalThis.trustedTypes = fabrica;
  try {
    const { direccionDeScript } = await cargar();
    assert.deepEqual(direccionDeScript('/sw.js'), { confiable: '/sw.js' });
    assert.deepEqual(direccionDeScript(WORKER), { confiable: WORKER });
    assert.equal(fabrica.creadas.length, 1);
    assert.equal(fabrica.creadas[0].nombre, 'app');
    assert.deepEqual(fabrica.creadas[0].claves, ['createScriptURL']);
  } finally {
    delete globalThis.trustedTypes;
  }
});

test('con Trusted Types: rechaza toda dirección fuera de la lista, también dentro de la política', async () => {
  const fabrica = fabricaFalsa();
  globalThis.trustedTypes = fabrica;
  try {
    const { direccionDeScript } = await cargar();
    for (const ruta of FUERA_DE_LA_LISTA) {
      assert.throws(() => direccionDeScript(ruta), TypeError, `debería rechazar: ${ruta}`);
    }
    direccionDeScript('/sw.js');
    const { createScriptURL } = fabrica.creadas[0].reglas;
    for (const ruta of FUERA_DE_LA_LISTA) {
      assert.throws(() => createScriptURL(ruta), TypeError, `la política debería rechazar: ${ruta}`);
    }
  } finally {
    delete globalThis.trustedTypes;
  }
});

test('sin Trusted Types: devuelve el texto de la lista y rechaza lo demás', async () => {
  const { direccionDeScript } = await cargar();
  assert.equal(direccionDeScript('/sw.js'), '/sw.js');
  for (const ruta of FUERA_DE_LA_LISTA) assert.throws(() => direccionDeScript(ruta), TypeError);
});
