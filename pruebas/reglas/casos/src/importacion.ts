// Caso que debe fallar: regla importacion (paquete fuera de la lista blanca).
import { a } from 'paquete-ajeno';
export const b = a;
