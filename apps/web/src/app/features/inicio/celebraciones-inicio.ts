import { Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { colorAvatar, DIAS_SEMANA, fechaCorta, iniciales, MESES, sumarDias } from './inicio-util';

/** Un cumpleanos, un aniversario en la empresa o una bienvenida. */
interface Celebracion {
  id: string;
  tipo: 'cumple' | 'aniversario' | 'bienvenida';
  nombre: string;
  fecha: string;
  fotoUrl: string | null;
  /** Solo los aniversarios: cuantos años cumple en la empresa. */
  anios: number | null;
}

/** Lo que devuelve /agenda/celebraciones (items del calendario). */
interface ItemCelebracion {
  id: string;
  tipo: 'cumple' | 'aniversario' | 'bienvenida' | 'feriado';
  titulo: string;
  fecha?: string;
  meta: { nombre?: string; fotoUrl?: string | null; anios?: number };
}

/**
 * Proximas celebraciones (B, elegida el 2026-10-16): las tres que vienen con
 * una insignia en la foto (cumpleanos, aniversario en la empresa o
 * bienvenida), el feriado que viene aparte y cuantas mas hay en dos meses.
 */
@Component({
  selector: 'app-celebraciones-inicio',
  imports: [RouterLink],
  templateUrl: './celebraciones-inicio.html',
  host: { style: 'display: contents' },
})
export class CelebracionesInicio {
  private readonly api = inject(ApiService);

  readonly hoy = input<string | null>(null);

  readonly celebraciones = signal<Celebracion[]>([]);
  readonly feriadoProximo = signal<{ nombre: string; fecha: string } | null>(null);
  readonly celebracionesMas = signal(0);
  readonly iniciales = iniciales;
  readonly colorAvatar = colorAvatar;

  constructor() {
    effect(() => {
      const hoy = this.hoy();
      if (!hoy) return;
      void this.api
        .get<ItemCelebracion[]>('/agenda/celebraciones', { desde: hoy, hasta: sumarDias(hoy, 60) })
        .then((items) => {
          const gente: Celebracion[] = [];
          for (const i of items) {
            if (i.tipo === 'feriado') continue;
            gente.push({
              id: i.id,
              tipo: i.tipo,
              nombre: i.meta.nombre ?? i.titulo,
              fecha: i.fecha ?? hoy,
              fotoUrl: i.meta.fotoUrl ?? null,
              anios: i.meta.anios ?? null,
            });
          }
          const feriado = items.find((i) => i.tipo === 'feriado');
          this.celebraciones.set(gente.slice(0, 3));
          this.celebracionesMas.set(Math.max(0, gente.length - 3));
          this.feriadoProximo.set(
            feriado ? { nombre: feriado.titulo, fecha: feriado.fecha ?? hoy } : null,
          );
        })
        .catch(() => undefined);
    });
  }

  esHoyCumple(fecha: string): boolean {
    return fecha === (this.hoy() ?? '');
  }

  /** "Hoy", "Mañana" o "20 oct"; las bienvenidas, "Entró el 2 oct" o "Entra el 20 oct". */
  cuandoCelebra(c: Celebracion): string {
    const hoy = this.hoy();
    if (c.fecha === hoy) return 'Hoy';
    if (hoy && c.fecha === sumarDias(hoy, 1)) return 'Mañana';
    if (c.tipo === 'bienvenida')
      return `${hoy && c.fecha < hoy ? 'Entró' : 'Entra'} el ${fechaCorta(c.fecha)}`;
    return fechaCorta(c.fecha);
  }

  /** "Cumpleaños", "3 años aquí" o "Bienvenida". */
  queCelebra(c: Celebracion): string {
    if (c.tipo === 'cumple') return 'Cumpleaños';
    if (c.tipo === 'bienvenida') return 'Bienvenida';
    return c.anios === 1 ? '1 año aquí' : `${c.anios ?? ''} años aquí`;
  }

  /** "hoy", "mañana" o "lunes 2 de noviembre" (el feriado que viene). */
  fechaFeriado(fecha: string): string {
    const hoy = this.hoy();
    if (fecha === hoy) return 'hoy';
    if (hoy && fecha === sumarDias(hoy, 1)) return 'mañana';
    const d = new Date(`${fecha}T12:00:00`);
    return `${DIAS_SEMANA[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  }
}
