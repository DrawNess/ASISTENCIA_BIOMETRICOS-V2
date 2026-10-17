import { Injectable, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { AuthService } from './auth.service';

interface EventoUso {
  tipo: 'pantalla' | 'accion' | 'error';
  nombre: string;
  detalle?: string;
  en: string;
}

const RUTA_ENVIO = '/api/v1/uso';
const CADA_MS = 60_000;
const LOTE = 200;
const GUARDAR_MAX = 500;

/**
 * Medicion de uso de la web (ADR-072): que pantalla abre cada persona y que
 * errores ve. Se acumula y se manda por lotes cada minuto, al esconder la
 * pestana y al cerrarla (sendBeacon). Solo con sesion abierta.
 */
@Injectable({ providedIn: 'root' })
export class UsoService {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private cola: EventoUso[] = [];
  private iniciado = false;
  private ultimaPantalla = '';

  /** Lo arranca el cascaron, que solo existe con sesion. */
  iniciar(): void {
    if (this.iniciado) return;
    this.iniciado = true;
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.pantalla(e.urlAfterRedirects);
    });
    this.pantalla(this.router.url);
    window.setInterval(() => this.enviar(), CADA_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.enviar(true);
    });
    window.addEventListener('pagehide', () => this.enviar(true));
  }

  pantalla(url: string): void {
    const ruta = rutaGenerica(url);
    if (!ruta || ruta === this.ultimaPantalla) return;
    this.ultimaPantalla = ruta;
    this.agregar('pantalla', ruta);
  }

  accion(nombre: string, detalle?: string): void {
    this.agregar('accion', nombre, detalle);
  }

  /** Un pedido a la API que fallo por el servidor o la red (los 4xx son del usuario y no cuentan). */
  fallo(metodo: string, ruta: string, status: number): void {
    if (status >= 400 && status < 500) return;
    this.agregar('error', `${metodo} ${rutaGenerica(ruta)}`, status === 0 ? 'sin conexión' : `HTTP ${status}`);
  }

  private agregar(tipo: EventoUso['tipo'], nombre: string, detalle?: string): void {
    if (!this.auth.usuario()) return;
    this.cola.push({ tipo, nombre: nombre.slice(0, 120), detalle: detalle?.slice(0, 300), en: new Date().toISOString() });
    if (this.cola.length >= 50) this.enviar();
  }

  private enviar(alCerrar = false): void {
    if (this.cola.length === 0 || !this.auth.usuario()) return;
    const lote = this.cola.splice(0, LOTE);
    const cuerpo = JSON.stringify({ eventos: lote });
    if (alCerrar && typeof navigator.sendBeacon === 'function') {
      // Al cerrar la pestana no hay tiempo para esperar la respuesta.
      if (!navigator.sendBeacon(RUTA_ENVIO, new Blob([cuerpo], { type: 'application/json' }))) this.devolver(lote);
      return;
    }
    fetch(RUTA_ENVIO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: cuerpo,
      credentials: 'same-origin',
      keepalive: true,
    })
      .then((r) => {
        if (!r.ok && r.status !== 400 && r.status !== 401) this.devolver(lote);
      })
      .catch(() => this.devolver(lote));
  }

  private devolver(lote: EventoUso[]): void {
    this.cola = [...lote, ...this.cola].slice(0, GUARDAR_MAX);
  }
}

/** "/permisos/123?x=1" -> "/permisos/:id": lo que se mide es la pantalla, no el registro. */
export function rutaGenerica(url: string): string {
  const sinQuery = url.split(/[?#]/)[0] ?? '';
  return sinQuery
    .split('/')
    .map((p) => (/^\d+$/.test(p) ? ':id' : p))
    .join('/');
}
