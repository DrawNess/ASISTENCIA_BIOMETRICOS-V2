import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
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
  type AjusteDto,
  type DetalleVacacionDto,
} from './vacaciones-modelo';

/** Una linea del historial: un permiso del sistema o un ajuste de RRHH. */
interface Movimiento {
  clave: string;
  cuando: string;
  titulo: string;
  detalle: string;
  gestion: number | null;
  dias: number;
  por: string | null;
  permisoId: number | null;
  ajuste: AjusteDto | null;
}

/**
 * El saldo de una persona leido como una cuenta: ganados − tomados =
 * disponibles. Cada gestion dice cuantos de sus dias se usaron y cuantos
 * quedan (los dias se descuentan de la gestion mas vieja primero), y abajo
 * va el historial de movimientos: cada permiso y cada dia registrado a mano.
 * Lo usan el detalle de RRHH y "mis vacaciones".
 */
@Component({
  selector: 'app-vacacion-resumen',
  imports: [RouterLink, ButtonModule, TagModule],
  templateUrl: './vacacion-resumen.html',
})
export class VacacionResumen {
  readonly datos = input.required<DetalleVacacionDto>();
  /** RRHH: puede registrar dias tomados y deshacer registros. */
  readonly puedeEditar = input(false);
  /** Pide registrar dias tomados en una gestion (null = sin gestion). */
  readonly registrar = output<number | null>();
  readonly eliminarAjuste = output<AjusteDto>();

  readonly dias = dias;
  readonly fechaCorta = fechaCorta;
  readonly mesAnio = mesAnio;
  readonly textoAlerta = textoAlerta;
  readonly severidadAlerta = severidadAlerta;
  readonly textoAntiguedad = textoAntiguedad;

  readonly r = computed(() => this.datos().resumen);

  /** Lo tomado, de donde sea: permisos del sistema mas dias registrados a mano. */
  readonly tomadosTotal = computed(() => {
    const r = this.r();
    return Math.round((r.tomados + r.tomadosPrevios) * 10) / 10;
  });

  /** Base sobre la que se cuenta: lo ganado mas lo sumado a favor. */
  readonly base = computed(() => this.r().ganados + this.r().ajustesAFavor);

  readonly pctPermisos = computed(() =>
    this.base() > 0 ? Math.min(100, (100 * this.r().tomados) / this.base()) : 0,
  );
  readonly pctPrevios = computed(() =>
    this.base() > 0 ? Math.min(100 - this.pctPermisos(), (100 * this.r().tomadosPrevios) / this.base()) : 0,
  );

  /** Gestiones cerradas y la que esta en curso, en una sola linea de tiempo. */
  readonly linea = computed(() => {
    const r = this.r();
    return r.enCurso ? [...r.gestiones, r.enCurso] : r.gestiones;
  });

  /** Permisos y ajustes juntos, del mas nuevo al mas viejo. */
  readonly movimientos = computed<Movimiento[]>(() => {
    const d = this.datos();
    const lista: Movimiento[] = [
      ...d.consumos.map((c) => ({
        clave: `p${c.id}`,
        cuando: c.desde,
        titulo: TIPO_LABEL[c.tipo] ?? c.tipo,
        detalle:
          `${fechaCorta(c.desde)}${c.hasta !== c.desde ? ` al ${fechaCorta(c.hasta)}` : ''}` +
          `${c.medioDia ? ' · medio dia' : ''} · aprobado en el sistema`,
        gestion: null,
        dias: -c.dias,
        por: null,
        permisoId: c.id,
        ajuste: null,
      })),
      ...d.ajustes.map((a) => ({
        clave: `a${a.id}`,
        cuando: a.creado.slice(0, 10),
        titulo: TIPO_AJUSTE_LABEL[a.tipo],
        detalle: a.motivo,
        gestion: a.gestion,
        dias: a.dias,
        por: a.por.nombreCompleto || a.por.email,
        permisoId: null,
        ajuste: a,
      })),
    ];
    return lista.sort((x, y) => y.cuando.localeCompare(x.cuando));
  });
}
