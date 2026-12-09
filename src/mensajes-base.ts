// Mensajes del worker de SQLite a la página. Los usan src/base.ts y src/trabajadores/sqlite.ts.
export type MensajeBase =
  | { tipo: 'esperando' }
  | { tipo: 'abierta'; aperturas: number }
  | { tipo: 'sin-candados' }
  | { tipo: 'error'; detalle: string };

export function esMensajeBase(dato: unknown): dato is MensajeBase {
  if (typeof dato !== 'object' || dato === null) return false;
  const m = dato as Record<string, unknown>;
  switch (m['tipo']) {
    case 'esperando':
    case 'sin-candados':
      return true;
    case 'abierta':
      return Number.isSafeInteger(m['aperturas']) && (m['aperturas'] as number) >= 1;
    case 'error':
      return typeof m['detalle'] === 'string';
    default:
      return false;
  }
}
