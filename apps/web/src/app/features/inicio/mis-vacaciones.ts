import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { conSaldo, fechaCorta, saldoActivo, type MisVacacionesDto } from '../vacaciones/vacaciones-modelo';
import { diasEntre, isoDe, MESES, type PermisoInicio } from './inicio-util';

/** Celda del mini calendario de permisos. */
interface DiaMini {
  fecha: string;
  dia: number;
  delMes: boolean;
  esHoy: boolean;
  estado: 'aprobado' | 'pendiente' | null;
}

/**
 * Mis vacaciones (elegido el 2026-10-16): tarjeta verde con los dias activos, la
 * barra de aprobados y en tramite, y el calendario con circulos. Lo activo, lo
 * prestado y las duodecimas van por separado (ADR-106); los dias, los de mis permisos.
 */
@Component({
  selector: 'app-mis-vacaciones',
  imports: [RouterLink],
  templateUrl: './mis-vacaciones.html',
  host: { style: 'display: contents' },
})
export class MisVacaciones implements OnInit {
  private readonly api = inject(ApiService);

  readonly permisos = input<PermisoInicio[]>([]);
  readonly hoy = input<string | null>(null);

  /** Los dias activos, lo prestado, las duodecimas (si las puede ver) y la proxima activacion (ADR-106). */
  readonly saldoVac = signal<{
    activos: number;
    prestados: number;
    total: number;
    duodecimas: number | null;
    activacion: { fecha: string; dias: number } | null;
  } | null>(null);
  readonly fechaCorta = fechaCorta;
  /** Sin permiso para ver los dias activos: la tarjeta va sin el numero ni la barra. */
  readonly sinSaldo = signal(false);
  readonly mesMini = signal<{ anio: number; mes: number }>(mesDeHoy());
  readonly diasSemanaMini = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

  ngOnInit(): void {
    void this.api
      .get<MisVacacionesDto>('/vacaciones/mias')
      .then((vac) => {
        if (!vac.vinculado) return;
        const a = saldoActivo(vac);
        if (!a) {
          this.sinSaldo.set(true);
          return;
        }
        const g = vac.resumen.enCurso;
        this.saldoVac.set({
          activos: a.activos,
          prestados: a.prestados,
          total: a.total,
          duodecimas: conSaldo(vac) ? vac.resumen.proporcionalEnCurso : null,
          activacion: g?.ganados ? { fecha: g.hasta, dias: g.ganados } : null,
        });
      })
      .catch(() => undefined);
  }

  /** Que dias del anio tienen permiso y en que estado (aprobado pisa pendiente). */
  private readonly estadoPorDia = computed(() => {
    const mapa = new Map<string, 'aprobado' | 'pendiente'>();
    for (const p of this.permisos()) {
      const estado =
        p.estado === 'aprobado'
          ? ('aprobado' as const)
          : p.estado === 'solicitado' || p.estado === 'aprobado_jefe'
            ? ('pendiente' as const)
            : null;
      if (!estado) continue;
      let d = new Date(`${p.fechaDesde.slice(0, 10)}T12:00:00`);
      const fin = new Date(`${p.fechaHasta.slice(0, 10)}T12:00:00`);
      for (let paso = 0; d <= fin && paso < 370; paso++) {
        const fecha = isoDe(d);
        if (estado === 'aprobado' || !mapa.has(fecha)) mapa.set(fecha, estado);
        d = new Date(d.getTime() + 86_400_000);
      }
    }
    return mapa;
  });

  /** Las 6 semanas del mes visible, arrancando en lunes. */
  private readonly diasMini = computed<DiaMini[]>(() => {
    const { anio, mes } = this.mesMini();
    const corrimiento = (new Date(anio, mes, 1).getDay() + 6) % 7;
    const estados = this.estadoPorDia();
    const hoy = this.hoy() ?? isoDe(new Date());
    const celdas: DiaMini[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(anio, mes, 1 - corrimiento + i);
      const fecha = isoDe(d);
      celdas.push({
        fecha,
        dia: d.getDate(),
        delMes: d.getMonth() === mes,
        esHoy: fecha === hoy,
        estado: estados.get(fecha) ?? null,
      });
    }
    return celdas;
  });

  /** Solo las semanas que tienen dias del mes (5 o 6 filas). */
  readonly diasMiniVisibles = computed(() => {
    const dias = this.diasMini();
    const filas: DiaMini[] = [];
    for (let i = 0; i < dias.length; i += 7) {
      const semana = dias.slice(i, i + 7);
      if (semana.some((d) => d.delMes)) filas.push(...semana);
    }
    return filas;
  });

  /** Dias de permiso del anio en curso: aprobados y en tramite. */
  readonly resumenPermisos = computed(() => {
    const anio = String(new Date().getFullYear());
    let aprobado = 0;
    let pendiente = 0;
    for (const p of this.permisos()) {
      if (!p.fechaDesde.startsWith(anio)) continue;
      // Un permiso por horas no suma días (ADR-096).
      const dias = p.horaDesde ? 0 : p.medioDia ? 0.5 : diasEntre(p.fechaDesde, p.fechaHasta);
      if (p.estado === 'aprobado') aprobado += dias;
      else if (p.estado === 'solicitado' || p.estado === 'aprobado_jefe') pendiente += dias;
    }
    return { aprobado, pendiente };
  });

  moverMesMini(paso: number): void {
    const { anio, mes } = this.mesMini();
    const d = new Date(anio, mes + paso, 1);
    this.mesMini.set({ anio: d.getFullYear(), mes: d.getMonth() });
  }

  /** "Septiembre 2026" */
  tituloMesMayus(): string {
    const { anio, mes } = this.mesMini();
    const t = `${MESES[mes]} ${anio}`;
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  /** Dias sin la "d": 247, 2.5. */
  numeroDias(n: number): string {
    return n % 1 ? n.toFixed(1) : String(n);
  }

  /** Porcentaje de la barra de vacaciones (un minimo visible si hay algo). */
  pctVac(parte: number, total: number): number {
    if (parte <= 0 || total <= 0) return 0;
    return Math.max(1.5, Math.min(100, (parte / total) * 100));
  }
}

function mesDeHoy(): { anio: number; mes: number } {
  const d = new Date();
  return { anio: d.getFullYear(), mes: d.getMonth() };
}
