import { Component } from '@angular/core';

/**
 * /movil es la app del celular como web instalable (ADR-095), servida por nginx desde la carpeta
 * movil-web. Si el servidor no entrega el index de esa carpeta al pedir "/movil" a secas (nginx
 * cae en el index de esta web), esta ruta lo manda al archivo exacto. Con la regla
 * `location /movil/ { try_files $uri $uri/ /movil/index.html; }` en nginx no hace falta.
 */
@Component({
  selector: 'app-movil-redirigir',
  template: `<p style="margin:48px auto;max-width:28rem;text-align:center;font:14px system-ui,sans-serif;color:#6e6d73">Abriendo la app…</p>`,
})
export class MovilRedirigir {
  constructor() {
    window.location.replace('/movil/index.html');
  }
}
