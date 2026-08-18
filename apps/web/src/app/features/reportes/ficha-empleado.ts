import { Component, computed, input, output } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import type { DiaReporteDto, EmpleadoReporteDto } from '../../core/api.service';

/** Un mes del periodo (el reporte de V1 va mes por mes, una hoja cada uno). */
interface MesReporte {
  label: string;
  dias: DiaReporteDto[];
}

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

/**
 * Ficha de asistencia de un empleado (estilo V1): cabecera con los totales
 * del periodo mas observaciones, y el detalle dia por dia agrupado por mes.
 * La usan el perfil individual y la impresion masiva por areas.
 */
@Component({
  selector: 'app-ficha-empleado',
  imports: [DatePipe, DecimalPipe, ButtonModule, TagModule],
  templateUrl: './ficha-empleado.html',
})
export class FichaEmpleado {
  readonly emp = input.required<EmpleadoReporteDto>();
  readonly desde = input('');
  readonly hasta = input('');
  /** Muestra los botones de marca manual (solo en el perfil, no al imprimir). */
  readonly editable = input(false);
  readonly editar = output<DiaReporteDto>();

  /** Dias agrupados por mes, saltando los que no aportan nada. */
  readonly meses = computed<MesReporte[]>(() => {
    const mapa = new Map<string, MesReporte>();
    for (const d of this.emp().dias) {
      if (!d.laborable && d.nMarcas === 0 && !d.feriadoNombre && !d.permiso) continue;
      const clave = d.fecha.slice(0, 7);
      let m = mapa.get(clave);
      if (!m) {
        const [anio = '', mes = ''] = clave.split('-');
        m = { label: `${MESES[Number(mes) - 1] ?? clave} ${anio}`, dias: [] };
        mapa.set(clave, m);
      }
      m.dias.push(d);
    }
    return [...mapa.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, m]) => m);
  });

  asignacion(dia: DiaReporteDto, rol: string): string {
    return dia.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 5) ?? '';
  }

  esperado(dia: DiaReporteDto, rol: string): string {
    return dia.asignaciones.find((a) => a.rol === rol)?.esperado?.slice(0, 5) ?? '';
  }

  /** 0=domingo .. 6=sabado, para pintar la fila como en V1. */
  diaSemana(fecha: string): number {
    return new Date(`${fecha}T12:00:00`).getDay();
  }
}
