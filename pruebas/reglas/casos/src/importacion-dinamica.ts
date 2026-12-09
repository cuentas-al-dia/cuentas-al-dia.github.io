// Caso que debe fallar: regla importacion (nombre calculado).
const nombre = './a.ts';
export const modulo = await import(nombre);
