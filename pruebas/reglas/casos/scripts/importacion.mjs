// Caso que debe fallar: regla importacion en scripts/ (paquete fuera de la lista blanca).
import paquete from 'paquete-ajeno';
export default paquete;
