// Caso que debe pasar: texto como nodo, clases, URL fija, temporizador con función e importación permitida.
import { useState } from 'preact/hooks';

export function Correcto() {
  const [texto] = useState('<b>esto se muestra como texto</b>');
  setTimeout(() => undefined, 10);
  return (
    <p class="nota">
      {texto} <a href="/privacidad.html">privacidad</a>
    </p>
  );
}
