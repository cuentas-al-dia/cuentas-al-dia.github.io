// Caso que debe fallar: regla html (nombre como texto).
const clave = 'outerHTML';
(document.body as unknown as Record<string, string>)[clave] = '<b>x</b>';
