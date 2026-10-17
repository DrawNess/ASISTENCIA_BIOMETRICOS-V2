import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { MESES } from './inicio-util';

const NUM = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 1 });

/**
 * Mi mes (2026-10-16): como va el mes hasta hoy, con lo mismo que despues
 * mira la planilla: dias con marca, atrasos (cuantos y cuantos minutos),
 * faltas y horas de mas. Hoy no cuenta como falta mientras el dia no termina.
 * Sale de /mi-asistencia; sin cuenta vinculada a un empleado no se muestra.
 */
@Component({
  selector: 'app-mi-mes',
  imports: [RouterLink],
  templateUrl: './mi-mes.html',
  host: { style: 'display: contents' },
})
export class MiMes {
  private readonly api = inject(ApiService);

  /** Hoy en la zona de la empresa (YYYY-MM-DD), del resumen de la agenda. */
  readonly hoy = input.required<string>();

  private readonly dias = signal<DiaReporteDto[] | null>(null);

  readonly nombreMes = computed(() => MESES[Number(this.hoy().slice(5, 7)) - 1] ?? '');

  readonly cifras = computed(() => {
    const dias = this.dias();
    if (!dias) return null;
    const hoy = this.hoy();
    const hastaHoy = dias.filter((d) => d.fecha <= hoy);
    const trabaja = hastaHoy.filter((d) => d.laborable && !d.feriadoNombre && !d.permiso);
    const atrasos = hastaHoy.filter((d) => d.retrasoMin > 0);
    const extras = hastaHoy.reduce((s, d) => s + (d.extrasHoras || 0), 0);
    return {
      conMarca: trabaja.filter((d) => d.nMarcas > 0).length,
      laborables: trabaja.length,
      atrasos: atrasos.length,
      atrasoMin: atrasos.reduce((s, d) => s + d.retrasoMin, 0),
      faltas: trabaja.filter((d) => d.fecha < hoy && d.nMarcas === 0).length,
      extras: NUM.format(Math.round(extras * 10) / 10),
      hayExtras: extras >= 0.05,
    };
  });

  constructor() {
    effect(() => {
      const hoy = this.hoy();
      void this.api
        .get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>('/mi-asistencia', {
          desde: `${hoy.slice(0, 7)}-01`,
          hasta: hoy,
        })
        .then((r) => this.dias.set(r.vinculado ? (r.empleado?.dias ?? []) : null))
        .catch(() => this.dias.set(null));
    });
  }
}
