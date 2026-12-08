// Corre al construir la imagen, en /opt/playwright. Arma un package.json y un package-lock.json
// con solo playwright-core, copiando su entrada del archivo de bloqueo de la app (bloqueo.json),
// para que npm ci lo instale con la versión y la integridad exactas.
// Si el bloqueo no trae playwright-core, no escribe nada y la imagen queda sin navegador.
import { readFileSync, writeFileSync } from 'node:fs';

const REGISTRO = 'https://registry.npmjs.org/';
const bloqueo = JSON.parse(readFileSync('bloqueo.json', 'utf8'));
const entrada = bloqueo.packages?.['node_modules/playwright-core'];

if (!entrada) {
  console.log('El archivo de bloqueo no trae playwright-core: la imagen queda sin navegador.');
} else {
  if (!entrada.resolved?.startsWith(REGISTRO) || !entrada.integrity?.startsWith('sha512-')) {
    throw new Error('playwright-core no viene del registro de npm o no trae integrity sha512');
  }
  if (entrada.dependencies || entrada.optionalDependencies) {
    throw new Error('playwright-core ahora tiene dependencias: hay que revisar este script');
  }
  const { dev, optional, peer, devOptional, ...limpia } = entrada;
  const raiz = { name: 'playwright-imagen', version: '0.0.0', private: true, dependencies: { 'playwright-core': entrada.version } };
  const bloqueoMinimo = {
    name: raiz.name,
    version: raiz.version,
    lockfileVersion: 3,
    requires: true,
    packages: { '': { name: raiz.name, version: raiz.version, dependencies: raiz.dependencies }, 'node_modules/playwright-core': limpia },
  };
  writeFileSync('package.json', `${JSON.stringify(raiz, null, 2)}\n`);
  writeFileSync('package-lock.json', `${JSON.stringify(bloqueoMinimo, null, 2)}\n`);
  console.log(`playwright-core ${entrada.version}, integridad ${entrada.integrity.slice(0, 20)}…`);
}
