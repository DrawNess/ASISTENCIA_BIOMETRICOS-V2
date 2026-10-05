import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  anios,
  dias,
  fechaCorta,
  filasKardex,
  severidadAlerta,
  textoAlerta,
  textoAntiguedad,
  type AjusteDto,
  type DetalleVacacionDto,
} from './vacaciones-modelo';

/**
 * Las vacaciones de una persona como las lleva RRHH en el kardex (ADR-060):
 * - el saldo en grande, con las duodecimas de la gestion en curso;
 * - la tabla gestion por gestion: cada fila es un anio de trabajo, arranca
 *   con el saldo que trae, resta lo que gozo en ese anio y suma lo que gana
 *   al cumplirlo;
 * - el detalle: cada vacacion con sus fechas, la reincorporacion, los dias
 *   habiles y el documento que la autorizo.
 * Lo usan el detalle de RRHH y "Mis vacaciones".
 */
@Component({
  selector: 'app-vacacion-resumen',
  imports: [RouterLink],
  templateUrl: './vacacion-resumen.html',
})
export class VacacionResumen {
  readonly datos = input.required<DetalleVacacionDto>();
  /** RRHH: registra vacaciones y deshace lo registrado sin fecha. */
  readonly puedeEditar = input(false);
  /** Pide registrar dias gozados sin fecha en una gestion (null = la que elija). */
  readonly registrarSinFechas = output<number | null>();
  readonly eliminarAjuste = output<AjusteDto>();

  readonly dias = dias;
  readonly anios = anios;
  readonly fechaCorta = fechaCorta;
  readonly textoAlerta = textoAlerta;
  readonly severidadAlerta = severidadAlerta;
  readonly textoAntiguedad = textoAntiguedad;

  readonly r = computed(() => this.datos().resumen);
  readonly libro = computed(() => this.datos().libro);
  readonly kardex = computed(() => filasKardex(this.datos()));

  /** Si alguna gestion tiene ajustes de RRHH (saldo inicial, correcciones): solo entonces va la columna. */
  readonly conAjustes = computed(() => this.libro().filas.some((f) => f.ajustes !== 0));

  readonly totales = computed(() => {
    const f = this.libro().filas;
    const suma = (k: 'generados' | 'gozados' | 'ajustes') => Math.round(f.reduce((s, x) => s + x[k], 0) * 100) / 100;
    return { generados: suma('generados'), gozados: suma('gozados'), ajustes: suma('ajustes') };
  });

  /** Lo ganado al cumplir cada gestion (sin las duodecimas), mas lo sumado a favor. */
  readonly cumplidas = computed(() => this.r().ganados + this.r().ajustesAFavor);
  readonly gozados = computed(() => Math.round((this.r().tomados + this.r().tomadosPrevios) * 100) / 100);

  readonly alertas = computed(() => this.r().alertas.filter((a) => a !== 'sin_fecha_ingreso'));

  pill(a: Parameters<typeof severidadAlerta>[0]): string {
    const s = severidadAlerta(a);
    return s === 'danger' ? 'vc-pill-rojo' : s === 'warn' ? 'vc-pill-amarillo' : 'vc-pill-gris';
  }
}
