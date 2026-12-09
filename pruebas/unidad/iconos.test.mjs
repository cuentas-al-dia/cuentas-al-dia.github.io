// Pruebas de scripts/iconos.mjs: PNG válido, del tamaño pedido y siempre igual.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { png } from '../../scripts/iconos.mjs';

test('png arma un PNG RGB del lado pedido', () => {
  for (const lado of [192, 512]) {
    const datos = png(lado);
    assert.deepEqual([...datos.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(datos.toString('ascii', 12, 16), 'IHDR');
    assert.equal(datos.readUInt32BE(16), lado);
    assert.equal(datos.readUInt32BE(20), lado);
    assert.equal(datos[25], 2); // RGB
    const largoIdat = datos.readUInt32BE(33);
    assert.equal(datos.toString('ascii', 37, 41), 'IDAT');
    assert.equal(inflateSync(datos.subarray(41, 41 + largoIdat)).length, (1 + lado * 3) * lado);
    assert.equal(datos.toString('ascii', datos.length - 8, datos.length - 4), 'IEND');
  }
});

test('png da los mismos bytes cada vez y rechaza lados raros', () => {
  assert.deepEqual(png(192), png(192));
  assert.throws(() => png(0));
  assert.throws(() => png(4096));
  assert.throws(() => png(19.5));
});
