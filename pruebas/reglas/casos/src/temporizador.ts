// Caso que debe fallar: regla eval (temporizador con texto).
const codigo = 'console.log(1)';
setTimeout(codigo as unknown as () => void, 10);
