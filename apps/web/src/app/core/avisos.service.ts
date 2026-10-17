import { Injectable, inject, signal } from '@angular/core';
import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import type { NotifDto } from './avisos';

/**
 * Lo que la campana y el Inicio muestran de las notificaciones, pedido una
 * sola vez: cuantas sin leer, cuantos permisos esperan en la bandeja, lo de
 * afuera (marcas del celular y cambios de celular por revisar) y la lista
 * ultima. La campana lo refresca cada 30 s; el Inicio solo lo lee.
 */
@Injectable({ providedIn: 'root' })
export class AvisosService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly noLeidas = signal(0);
  /** Todo lo que espera mi aprobacion: permisos y vacaciones, anticipos y prestamos, horas extra. */
  readonly bandeja = signal(0);
  /** La bandeja por tipo, para decir que es lo que espera. */
  readonly bandejaPorTipo = signal({ permisos: 0, adelantos: 0, horasExtra: 0 });
  /** Marcas del celular por revisar y cambios de celular por aprobar (ADR-066). */
  readonly afuera = signal<{ porRevisar: number; celulares: number }>({
    porRevisar: 0,
    celulares: 0,
  });
  /** La ultima lista traida (las 20 mas nuevas), sin leer primero segun la API. */
  readonly lista = signal<NotifDto[]>([]);

  /**
   * Refresca los numeritos y, si hay algo sin leer, la lista. Devuelve las
   * notificaciones nuevas desde la ultima vez (para los emergentes): cuales
   * son nuevas se recuerda por usuario en localStorage, asi no se repiten al
   * recargar la pagina.
   */
  async refrescar(): Promise<NotifDto[]> {
    const r = await this.api.get<{
      bandeja: number;
      porTipo?: { permisos: number; adelantos: number; horasExtra: number };
      noLeidas: number;
    }>('/notificaciones/resumen');
    this.bandeja.set(r.bandeja);
    this.bandejaPorTipo.set(r.porTipo ?? { permisos: r.bandeja, adelantos: 0, horasExtra: 0 });
    this.noLeidas.set(r.noLeidas);
    if (this.auth.tiene('marcas.fuera.revisar') || this.auth.tiene('permisos.aprobar')) {
      const a = await this.api
        .get<{ porRevisar: number; celulares: number }>('/marcas-fuera/resumen')
        .catch(() => null);
      this.afuera.set(a ?? { porRevisar: 0, celulares: 0 });
    }
    if (r.noLeidas === 0) return [];
    const lista = await this.cargarLista();
    const clave = `gx-notif-vista:${this.auth.usuario()?.id ?? 0}`;
    const base = Number(localStorage.getItem(clave) ?? 0);
    const nuevas = lista.filter((n) => !n.leida && n.id > base);
    localStorage.setItem(clave, String(lista.reduce((m, n) => Math.max(m, n.id), base)));
    return nuevas;
  }

  async cargarLista(): Promise<NotifDto[]> {
    const lista = await this.api.get<NotifDto[]>('/notificaciones');
    this.lista.set(lista);
    return lista;
  }

  /** Todas como leidas: el numerito se apaga y la lista queda marcada. */
  async marcarLeidas(): Promise<void> {
    await this.api.post('/notificaciones/leidas', {}).catch(() => undefined);
    this.noLeidas.set(0);
    const ahora = new Date().toISOString();
    this.lista.update((l) => l.map((n) => (n.leida ? n : { ...n, leida: ahora })));
  }
}
