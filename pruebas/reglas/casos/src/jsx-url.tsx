// Caso que debe fallar: regla jsx (URL dinámica).
const destino = location.hash.slice(1);
export const A = () => <a href={destino}>x</a>;
