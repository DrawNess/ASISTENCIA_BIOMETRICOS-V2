import { Component, computed, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TagModule } from 'primeng/tag';
import { TIPO_LABEL } from '../permisos/permiso-modelo';
import {
  TIPO_AJUSTE_LABEL,
  dias,
  fechaCorta,
  mesAnio,
  severidadAlerta,
  textoAlerta,
  textoAntiguedad,
  type DetalleVacacionDto,
} from './vacaciones-modelo';

/**
 * El saldo de una persona contado gestion por gestion: lo que gano cada
 * anio, cada permiso que desconto y cada ajuste de RRHH. Lo usan la pagina
 * de detalle (RRHH) y "mis vacaciones" (el trabajador), que ven lo mismo.
 */
@Component({
  selector: 'app-vacacion-resumen',
  imports: [DatePipe, RouterLink, TagModule],
  templateUrl: './vacacion-resumen.html',
})
export class VacacionResumen {
  readonly datos = input.required<DetalleVacacionDto>();
  /** Si se muestra el enlace a cada permiso (el trabajador y RRHH lo tienen). */
  readonly conEnlaces = input(true);

  readonly tipoLabel = TIPO_LABEL;
  readonly tipoAjusteLabel = TIPO_AJUSTE_LABEL;
  readonly dias = dias;
  readonly fechaCorta = fechaCorta;
  readonly mesAnio = mesAnio;
  readonly textoAlerta = textoAlerta;
  readonly severidadAlerta = severidadAlerta;
  readonly textoAntiguedad = textoAntiguedad;

  readonly r = computed(() => this.datos().resumen);

  /** Gestiones cerradas y la que esta en curso, en una sola linea de tiempo. */
  readonly linea = computed(() => {
    const r = this.r();
    return r.enCurso ? [...r.gestiones, r.enCurso] : r.gestiones;
  });

  /** Porcentaje tomado sobre lo ganado, para la barra. */
  readonly pctTomado = computed(() => {
    const r = this.r();
    const consumido = r.tomados - Math.min(0, r.ajustes);
    return r.ganados > 0 ? Math.min(100, Math.round((100 * consumido) / r.ganados)) : 0;
  });
}
