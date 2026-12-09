// Textos de la interfaz en español (skill interfaz-financiera, §9): ninguno va escrito en el código.
// También los lee scripts/compilar.mjs para el título y el manifiesto.
export const textos = {
  nombre: 'Finanzas',
  nombreCorto: 'Finanzas',
  descripcion: 'Tus finanzas personales, guardadas en tu equipo.',
  titulo: 'Estado de la app · prueba de actualización 2',
  version: 'Versión',
  almacenamiento: 'Almacenamiento permanente',
  almacenamientoSi: 'Concedido: el navegador no borra los datos por falta de espacio',
  almacenamientoNo: 'No concedido: el navegador podría borrar los datos si le falta espacio',
  almacenamientoPidiendo: 'Consultando…',
  almacenamientoNoDisponible: 'Este navegador no permite pedirlo',
  base: 'Base de datos',
  baseAbriendo: 'Abriendo…',
  baseAbierta: (aperturas: number) =>
    aperturas === 1 ? 'Abierta. Es la primera vez que se abre en este equipo' : `Abierta. Se ha abierto ${aperturas} veces en este equipo`,
  baseOtraVentana: 'La app está abierta en otra ventana. Ciérrala y esta se abrirá sola.',
  baseError: 'No se pudo abrir. Tus datos no se borraron. Vuelve a cargar la app; si sigue igual, avísale a quien la mantiene.',
  baseSinCandados: 'Este navegador no permite abrir la base con seguridad. Usa Chrome o Edge actualizados.',
  nuevaVersion: 'Hay una versión nueva de la app.',
  actualizar: 'Actualizar',
  privacidad: 'Política de privacidad',
  licencias: 'Licencias',
} as const;
