import { Component, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MESES } from './inicio-util';

/** Un evento de mi agenda de los proximos 7 dias (/agenda/resumen). */
export interface EventoProximo {
  id: number;
  titulo: string;
  tipo?: string;
  inicia: string;
  lugar: string | null;
  todoElDia: boolean;
}

/** Proximos eventos de mi agenda: los tres que vienen, con el bloque de fecha. */
@Component({
  selector: 'app-proximos-eventos',
  imports: [DatePipe, RouterLink],
  templateUrl: './proximos-eventos.html',
  host: { style: 'display: contents' },
})
export class ProximosEventos {
  readonly proximos = input<EventoProximo[]>([]);

  /** Para el bloque de fecha: mes arriba, dia abajo. */
  bloqueFecha(iso: string): { mes: string; dia: number } {
    const d = new Date(iso);
    return { mes: MESES[d.getMonth()]!.slice(0, 3), dia: d.getDate() };
  }
}
