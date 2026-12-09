// Caso que debe fallar: regla jsx (dangerouslySetInnerHTML).
export const A = () => <div dangerouslySetInnerHTML={{ __html: '<b>x</b>' }} />;
