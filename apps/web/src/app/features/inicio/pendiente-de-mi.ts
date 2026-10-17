import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AvisosService } from '../../core/avisos.service';
import { enlaceAviso, resolverAviso } from '../../core/avisos';

/**
 * Pendiente de mi: lo que pide accion (solicitudes por aprobar, marcas del
 * celular por revisar, cambios de celular) y los avisos de la campana. Todo
 * lo trae el menu cada 30 s (AvisosService): aca solo se lee.
 */
@Component({
  selector: 'app-pendiente-de-mi',
  imports: [DatePipe, RouterLink],
  templateUrl: './pendiente-de-mi.html',
  host: { style: 'display: contents' },
})
export class PendienteDeMi {
  private readonly notif = inject(AvisosService);

  /** Todo lo que espera mi aprobacion: permisos y vacaciones, anticipos y prestamos, horas extra. */
  readonly bandeja = this.notif.bandeja;
  /** "2 permisos · 1 anticipo o préstamo · 3 días de horas extra": que es lo que espera. */
  readonly detalleBandeja = computed(() => {
    const t = this.notif.bandejaPorTipo();
    const partes = [
      t.permisos ? `${t.permisos} ${t.permisos === 1 ? 'permiso' : 'permisos'}` : '',
      t.adelantos
        ? `${t.adelantos} ${t.adelantos === 1 ? 'anticipo o préstamo' : 'anticipos o préstamos'}`
        : '',
      t.horasExtra
        ? `${t.horasExtra} ${t.horasExtra === 1 ? 'día de horas extra' : 'días de horas extra'}`
        : '',
    ].filter(Boolean);
    return partes.join(' · ') || 'Requiere acción';
  });
  /** Marcas del celular por revisar y cambios de celular por aprobar (ADR-066). */
  readonly afuera = this.notif.afuera;
  /** Avisos sin leer de la campana (para "Notificaciones · N nuevas"). */
  readonly noLeidas = this.notif.noLeidas;
  /** Los 5 sin leer mas nuevos, con el mismo titulo, detalle y destino que la campana. */
  readonly avisos = computed(() =>
    this.notif
      .lista()
      .filter((n) => !n.leida)
      .slice(0, 5)
      .map((n) => {
        const r = resolverAviso(n);
        const e = enlaceAviso(r.ruta);
        return {
          id: n.id,
          creado: n.creado,
          titulo: r.titulo,
          detalle: r.detalle,
          ruta: e.ruta,
          params: e.params,
        };
      }),
  );
  readonly notifAbiertas = signal(false);

  /** Marca leidos los avisos de la campana; lo que requiere accion (la bandeja) se queda. */
  async marcarAvisosLeidos(): Promise<void> {
    await this.notif.marcarLeidas();
    this.notifAbiertas.set(false);
  }
}
