// Caso que debe fallar: regla jsx (propiedades esparcidas).
const propiedades = { title: 'x' };
export const A = () => <a {...propiedades}>x</a>;
