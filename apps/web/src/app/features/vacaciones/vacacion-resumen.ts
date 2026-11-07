import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  anios,
  conSaldo,
  dias,
  fechaCorta,
  filasKardex,
  saldoActivo,
  severidadAlerta,
  textoAlerta,
  textoAntiguedad,
  type AjusteDto,
  type VacacionesDto,
} from './vacaciones-modelo';

/**
 * Las vacaciones de una persona como las lleva RRHH en el kardex (ADR-060):
 * - el saldo en grande y la cuenta del ERP: dias activos, gozados, Total dias y
 *   lo prestado; aparte las duodecimas de la gestion en curso, que no estan
 *   activas (ADR-106);
 * - la tabla gestion por gestion: cada fila es un anio de trabajo, arranca
 *   con el saldo que trae, resta lo que gozo en ese anio y suma lo que gana
 *   al cumplirlo;
 * - el detalle: cada vacacion con sus fechas, la reincorporacion, los dias
 *   habiles y el documento que la autorizo.
 * Lo usan el detalle de RRHH y "Mis vacaciones". Quien no tiene `vacaciones.saldo`
 * (ADR-076) ve su saldo, la cuenta y el detalle: la API no manda duodecimas ni libro.
 */
@Component({
  selector: 'app-vacacion-resumen',
  imports: [RouterLink],
  templateUrl: './vacacion-resumen.html',
})
export class VacacionResumen {
  readonly datos = input.required<VacacionesDto>();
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

  /** El detalle con el saldo y el libro; null cuando la persona no puede ver su saldo (ADR-076). */
  readonly completo = computed(() => {
    const d = this.datos();
    return conSaldo(d) ? d : null;
  });
  /** La cuenta sin duodecimas de quien no ve el saldo completo (ADR-106). */
  readonly activo = computed(() => saldoActivo(this.datos()));
  readonly kardex = computed(() => filasKardex(this.datos()));

  /** Si alguna gestion tiene ajustes de RRHH (saldo inicial, correcciones): solo entonces va la columna. */
  readonly conAjustes = computed(() => this.completo()?.libro.filas.some((f) => f.ajustes !== 0) ?? false);

  readonly totales = computed(() => {
    const f = this.completo()?.libro.filas ?? [];
    const suma = (k: 'generados' | 'gozados' | 'ajustes') => Math.round(f.reduce((s, x) => s + x[k], 0) * 100) / 100;
    return { generados: suma('generados'), gozados: suma('gozados'), ajustes: suma('ajustes') };
  });

  /** Lo ganado al cumplir cada gestion (sin las duodecimas), mas lo sumado a favor. */
  readonly cumplidas = computed(() => {
    const c = this.completo();
    return c ? c.resumen.ganados + c.resumen.ajustesAFavor : 0;
  });
  readonly gozados = computed(() => {
    const r = this.datos().resumen;
    return Math.round((r.tomados + r.tomadosPrevios) * 100) / 100;
  });

  readonly alertas = computed(() => (this.completo()?.resumen.alertas ?? []).filter((a) => a !== 'sin_fecha_ingreso'));

  pill(a: Parameters<typeof severidadAlerta>[0]): string {
    const s = severidadAlerta(a);
    return s === 'danger' ? 'vc-pill-rojo' : s === 'warn' ? 'vc-pill-amarillo' : 'vc-pill-gris';
  }
}
