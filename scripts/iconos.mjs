// Íconos de la app (192 y 512 px, y uno adaptable de 512 para Android), dibujados como PNG sin
// dependencias: así el repositorio no lleva archivos binarios. Diseño provisional hasta que David
// elija la identidad visual en I1 (06-plan-etapa-d.md, opción a): tres renglones de un libro.
import { crc32, deflateSync } from 'node:zlib';

const FONDO = [0x1d, 0x3a, 0x34];
const TINTA = [0xe9, 0xef, 0xe9];
// Renglones: [y, alto, x inicial, x final], en fracciones del lado. Quedan dentro de la zona segura
// de los íconos adaptables (un círculo de radio 0,4 en el centro).
const RENGLONES = [
  [0.34, 0.07, 0.28, 0.72],
  [0.465, 0.07, 0.28, 0.62],
  [0.59, 0.07, 0.28, 0.52],
];

function trozo(tipo, datos) {
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'ascii'), datos]);
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const control = Buffer.alloc(4);
  control.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([largo, cuerpo, control]);
}

export function png(lado) {
  if (!Number.isInteger(lado) || lado < 16 || lado > 1024) throw new Error(`lado no válido: ${lado}`);
  const fila = 1 + lado * 3;
  const pixeles = Buffer.alloc(fila * lado);
  for (let y = 0; y < lado; y++) {
    pixeles[y * fila] = 0; // sin filtro
    for (let x = 0; x < lado; x++) {
      const fx = (x + 0.5) / lado;
      const fy = (y + 0.5) / lado;
      const enRenglon = RENGLONES.some(([ry, alto, x0, x1]) => fy >= ry && fy < ry + alto && fx >= x0 && fx < x1);
      const color = enRenglon ? TINTA : FONDO;
      color.forEach((c, i) => { pixeles[y * fila + 1 + x * 3 + i] = c; });
    }
  }
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(lado, 0);
  cabecera.writeUInt32BE(lado, 4);
  cabecera.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB, compresión y filtro estándar, sin entrelazado
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo('IHDR', cabecera),
    trozo('IDAT', deflateSync(pixeles, { level: 9 })),
    trozo('IEND', Buffer.alloc(0)),
  ]);
}

export const COLOR_FONDO = `#${FONDO.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
