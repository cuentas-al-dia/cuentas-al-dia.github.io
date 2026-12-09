// Entrada de la app. Dentro de un marco no arranca nada: ni la base, ni el service worker, ni ningún
// pedido de token (01-arquitectura.md §5). contra-marcos.ts ya dejó la página oculta en ese caso.
import { render } from 'preact';
import { App } from './app.tsx';
import './estilos.css';

if (self === top) {
  const raiz = document.getElementById('app');
  if (raiz) render(<App />, raiz);
}
