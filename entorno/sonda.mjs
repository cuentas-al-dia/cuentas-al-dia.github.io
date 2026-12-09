// Sonda de los servicios del PC en host.docker.internal (revisiones I0-3 y EC-9). Sin dependencias.
// Corre al construir la imagen (antes del código de Playwright) y en verificar, desde instalar.
// Uso: node sonda.mjs <puerto que no debe responder> ... [-- <puerto informativo> ...]
// Cada línea dice OK, FALLA o INFO. Sale con 1 si responde alguno de los puertos antes de "--".
import { connect } from 'node:net';

const HOST = 'host.docker.internal';
const argumentos = process.argv.slice(2);
const corte = argumentos.indexOf('--');
const prohibidos = corte === -1 ? argumentos : argumentos.slice(0, corte);
const informativos = corte === -1 ? [] : argumentos.slice(corte + 1);
const esPuerto = (p) => /^\d{1,5}$/.test(p) && Number(p) >= 1 && Number(p) <= 65535;

if (!prohibidos.length || ![...prohibidos, ...informativos].every(esPuerto)) {
  console.error('Uso: node sonda.mjs <puerto> ... [-- <puerto informativo> ...]');
  process.exit(2);
}

const responde = (puerto) => new Promise((resolver) => {
  const s = connect({ host: HOST, port: Number(puerto), timeout: 3000 });
  const fin = (resultado) => { s.destroy(); resolver(resultado); };
  s.on('connect', () => fin(true));
  s.on('timeout', () => fin(false));
  s.on('error', () => fin(false));
});

let fallas = 0;
for (const p of prohibidos) {
  if (await responde(p)) {
    console.log(`FALLA  sonda · ${HOST}:${p} responde`);
    fallas += 1;
  } else {
    console.log(`OK     sonda · ${HOST}:${p} no responde`);
  }
}
for (const p of informativos) {
  console.log(`INFO   sonda · ${HOST}:${p} ${(await responde(p)) ? 'responde' : 'no responde'}`);
}
process.exit(fallas ? 1 : 0);
