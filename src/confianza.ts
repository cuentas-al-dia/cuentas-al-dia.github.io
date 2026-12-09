// La política de Trusted Types "app", la única de la página (01-arquitectura.md §5.1).
// Solo crea direcciones de script, y solo para la lista cerrada de archivos propios: el service
// worker y el worker de SQLite. No crea HTML ni scripts: esas llamadas fallan.
interface PoliticaDeConfianza {
  createScriptURL(entrada: string): unknown;
}
interface FabricaDeConfianza {
  createPolicy(nombre: string, reglas: { createScriptURL(entrada: string): string }): PoliticaDeConfianza;
}

const PERMITIDAS: ReadonlySet<string> = new Set(['/sw.js', __RUTA_WORKER__]);
let politica: PoliticaDeConfianza | undefined;

function comprobar(ruta: string): string {
  if (!PERMITIDAS.has(ruta)) throw new TypeError(`Dirección de script no permitida: ${ruta}`);
  return ruta;
}

// La dirección como TrustedScriptURL, o como texto si el navegador no tiene Trusted Types.
// Los tipos de la DOM piden string | URL para Worker y register, aunque el navegador espera el objeto.
export function direccionDeScript(ruta: string): string {
  comprobar(ruta);
  const fabrica = (globalThis as { trustedTypes?: FabricaDeConfianza }).trustedTypes;
  if (!fabrica) return ruta;
  politica ??= fabrica.createPolicy('app', { createScriptURL: comprobar });
  return politica.createScriptURL(ruta) as string;
}
