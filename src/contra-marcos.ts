// Primer script de la página, clásico y sin defer: corre antes de que exista el cuerpo.
// Muestra la página solo si no está dentro de un marco (01-arquitectura.md §5). Dentro de un marco,
// main.tsx tampoco arranca: ni la base, ni el service worker, ni ningún pedido de token.
if (self === top) document.documentElement.classList.add('fuera-de-marco');
