import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import type { MessageService } from 'primeng/api';
import type { ApiService } from '../../core/api.service';
import type { AnuncioDto } from './anuncio-card';

export interface Reaccion {
  emoji: string;
  total: number;
}

/**
 * Las reacciones de un anuncio (ADR-031), las mismas en la tarjeta de
 * /anuncios y en la del tablon del Inicio: optimistas (el mismo emoji quita,
 * otro cambia); si la API falla, vuelven a como estaban. Los anuncios viejos
 * solo tenian "me gusta": cuenta como 👍.
 */
export class ReaccionesAnuncio {
  private readonly listaLocal = signal<Reaccion[] | null>(null);
  private readonly miaLocal = signal<string | null | undefined>(undefined);

  constructor(
    private readonly anuncio: () => AnuncioDto,
    private readonly api: ApiService,
    private readonly toast: MessageService,
  ) {}

  lista(): Reaccion[] {
    const a = this.anuncio();
    return (
      this.listaLocal() ??
      a.reacciones ??
      (a.meGusta > 0 ? [{ emoji: '👍', total: a.meGusta }] : [])
    );
  }

  mia(): string | null {
    const local = this.miaLocal();
    if (local !== undefined) return local;
    const a = this.anuncio();
    return a.miReaccion ?? (a.yoMeGusta ? '👍' : null);
  }

  async reaccionar(emoji: string): Promise<void> {
    const antes = { lista: this.lista().map((r) => ({ ...r })), mia: this.mia() };
    const conteo = new Map(antes.lista.map((r) => [r.emoji, r.total]));
    if (antes.mia) conteo.set(antes.mia, (conteo.get(antes.mia) ?? 1) - 1);
    const nueva = antes.mia === emoji ? null : emoji;
    if (nueva) conteo.set(nueva, (conteo.get(nueva) ?? 0) + 1);
    this.listaLocal.set(
      [...conteo.entries()]
        .filter(([, t]) => t > 0)
        .map(([e, total]) => ({ emoji: e, total }))
        .sort((a, b) => b.total - a.total),
    );
    this.miaLocal.set(nueva);
    try {
      const r = await this.api.post<{ reacciones: Reaccion[]; miReaccion: string | null }>(
        `/anuncios/${this.anuncio().id}/reaccion`,
        { emoji },
      );
      this.listaLocal.set(r.reacciones);
      this.miaLocal.set(r.miReaccion);
    } catch (e) {
      this.listaLocal.set(antes.lista);
      this.miaLocal.set(antes.mia);
      const detalle =
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'Algo salió mal';
      this.toast.add({ severity: 'error', summary: 'No se pudo reaccionar', detail: detalle });
    }
  }
}
