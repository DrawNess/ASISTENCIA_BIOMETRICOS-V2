import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { ApiService, type DiaReporteDto, type EmpleadoReporteDto, type SucursalDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Avatar } from '../../core/avatar';

interface Celda {
  label: string;
  clase: string;
  titulo: string;
}

/** Lo que resume la fila de una persona, con los mismos dias que muestran las celdas. */
interface ResumenFila {
  puntual: number;
  laborables: number;
  retrasoMin: number;
  faltas: number;
  permisos: number;
  horas: number;
  esperadas: number;
  porRevisar: number;
  /** Algo que mirar: retraso, falta, marcas por revisar o incompletas. */
  novedades: boolean;
}

interface Fila {
  emp: EmpleadoReporteDto;
  celdas: Celda[];
  resumen: ResumenFila;
}

interface Grupo {
  area: string;
  color: string | null;
  filas: Fila[];
  puntualidad: number;
  retrasoMin: number;
  faltas: number;
}

interface DiaCab {
  dia: number;
  fecha: string;
  letra: string;
  /** Domingo o feriado: la columna va en gris. */
  libre: boolean;
  hoy: boolean;
  futuro: boolean;
  feriado: string | null;
}

const LETRAS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Timesheet mensual (ADR-087): toda la gente que quien mira puede ver (la empresa
 * con reportes.ver, su equipo con reportes.equipo, ADR-086), agrupada por area,
 * con su foto, cargo y sucursal, un dia por columna y el resumen del mes al final
 * de la fila. Usa toda la pantalla. Los filtros son de pantalla: la API ya acoto.
 */
@Component({
  selector: 'app-timesheet',
  imports: [FormsModule, SelectModule, InputTextModule, Avatar],
  templateUrl: './timesheet.html',
  styleUrl: './timesheet.css',
})
export class Timesheet implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly sucursales = signal<SucursalDto[]>([]);
  readonly empleados = signal<EmpleadoReporteDto[]>([]);
  readonly cargando = signal(false);
  readonly mes = signal(mesDe(new Date()));
  readonly hoy = iso(new Date());

  // ---- filtros de pantalla ----
  readonly sucursalId = signal<number | null>(null);
  readonly area = signal<string | null>(null);
  readonly busqueda = signal('');
  readonly soloNovedades = signal(false);

  /**
   * RR.HH. y el admin ven toda la empresa; el jefe, su equipo (ADR-086). Al jefe no se le
   * muestran los minutos de retraso ni el resumen del mes (eso es de RR.HH., que descuenta):
   * en la celda ve "R", llego tarde, y nada mas.
   */
  readonly esEmpresa = computed(() => this.auth.tiene('reportes.ver'));

  readonly mesTexto = computed(() => {
    const [a = 2026, m = 1] = this.mes().split('-').map(Number);
    const nombre = MESES[m - 1] ?? '';
    return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${a}`;
  });
  readonly esMesActual = computed(() => this.mes() >= this.hoy.slice(0, 7));

  /** Del 1 al ultimo dia del mes, con la letra del dia de la semana y si es libre, hoy o futuro. */
  readonly diasCab = computed<DiaCab[]>(() => {
    const [a = 2026, m = 1] = this.mes().split('-').map(Number);
    const n = new Date(Date.UTC(a, m, 0)).getUTCDate();
    const feriados = this.feriados();
    return Array.from({ length: n }, (_, i) => {
      const dia = i + 1;
      const fecha = `${this.mes()}-${String(dia).padStart(2, '0')}`;
      const dow = new Date(Date.UTC(a, m - 1, dia)).getUTCDay();
      const feriado = feriados.get(fecha) ?? null;
      return { dia, fecha, letra: LETRAS[dow] ?? '', libre: dow === 0 || !!feriado, hoy: fecha === this.hoy, futuro: fecha > this.hoy, feriado };
    });
  });

  /** Los feriados del mes salen de los dias del reporte (cualquier persona los trae). */
  private readonly feriados = computed(() => {
    const mapa = new Map<string, string>();
    for (const e of this.empleados()) for (const d of e.dias) if (d.feriadoNombre) mapa.set(d.fecha, d.feriadoNombre);
    return mapa;
  });

  /** Las areas que aparecen, para el filtro de RR.HH. */
  readonly areas = computed(() =>
    [...new Set(this.empleados().map((e) => e.area ?? 'Sin área'))].sort((x, y) => x.localeCompare(y, 'es')).map((a) => ({ label: a, value: a })),
  );

  private readonly filas = computed<Fila[]>(() => {
    const q = this.busqueda().trim().toLocaleLowerCase('es');
    const suc = this.sucursales().find((s) => s.id === this.sucursalId())?.codigo ?? null;
    const dias = this.diasCab();
    return this.empleados()
      .filter((e) => !suc || e.sucursal === suc)
      .filter((e) => !this.area() || (e.area ?? 'Sin área') === this.area())
      .filter((e) => !q || e.nombre.toLocaleLowerCase('es').includes(q))
      .map((emp) => {
        const porFecha = new Map(emp.dias.map((d) => [d.fecha, d]));
        const celdas = dias.map((c) => this.celda(porFecha.get(c.fecha), c));
        return { emp, celdas, resumen: this.resumir(emp.dias) };
      })
      .filter((f) => !this.soloNovedades() || f.resumen.novedades);
  });

  /** Por area, en orden alfabetico, con los subtotales del grupo. */
  readonly grupos = computed<Grupo[]>(() => {
    const porArea = new Map<string, Fila[]>();
    for (const f of this.filas()) {
      const k = f.emp.area ?? 'Sin área';
      porArea.set(k, [...(porArea.get(k) ?? []), f]);
    }
    return [...porArea.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'es'))
      .map(([area, filas]) => {
        const orden = [...filas].sort((x, y) => x.emp.nombre.localeCompare(y.emp.nombre, 'es'));
        const puntual = orden.reduce((s, f) => s + f.resumen.puntual, 0);
        const lab = orden.reduce((s, f) => s + f.resumen.laborables, 0);
        return {
          area,
          color: orden[0]?.emp.areaColor ?? null,
          filas: orden,
          puntualidad: this.pct(puntual, lab),
          retrasoMin: orden.reduce((s, f) => s + f.resumen.retrasoMin, 0),
          faltas: orden.reduce((s, f) => s + f.resumen.faltas, 0),
        };
      });
  });

  readonly totales = computed(() => {
    const filas = this.filas();
    const puntual = filas.reduce((s, f) => s + f.resumen.puntual, 0);
    const lab = filas.reduce((s, f) => s + f.resumen.laborables, 0);
    return {
      personas: filas.length,
      laborables: Math.max(0, ...filas.map((f) => f.resumen.laborables)),
      puntualidad: this.pct(puntual, lab),
      porRevisar: filas.reduce((s, f) => s + f.resumen.porRevisar, 0),
    };
  });

  readonly subtitulo = computed(() =>
    this.esEmpresa()
      ? 'Toda la empresa, día por día. Toca un día o el nombre para ir a su ficha de asistencia.'
      : 'Tu gente, por área. Toca el nombre para ver sus vacaciones y permisos.',
  );

  /** El Excel del mes con el mismo alcance (la API acota) y la sucursal elegida. */
  readonly excelUrl = computed(() => {
    const [desde, hasta] = this.rango();
    const suc = this.sucursalId();
    return `/api/v1/reportes/excel?desde=${desde}&hasta=${hasta}${suc ? `&sucursalId=${suc}` : ''}`;
  });

  async ngOnInit(): Promise<void> {
    this.api
      .get<SucursalDto[]>('/sucursales')
      .then((s) => this.sucursales.set(s))
      .catch(() => undefined);
    await this.cargar();
  }

  async cambiarMes(delta: number): Promise<void> {
    if (delta > 0 && this.esMesActual()) return;
    const [a = 2026, m = 1] = this.mes().split('-').map(Number);
    this.mes.set(mesDe(new Date(Date.UTC(a, m - 1 + delta, 1))));
    await this.cargar();
  }

  /** Del 1 al ultimo dia del mes, o hasta hoy si el mes esta en curso: lo que falta no es falta. */
  private rango(): [string, string] {
    const [a = 2026, m = 1] = this.mes().split('-').map(Number);
    const fin = `${this.mes()}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`;
    return [`${this.mes()}-01`, fin > this.hoy ? this.hoy : fin];
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    const [desde, hasta] = this.rango();
    try {
      const r = await this.api.get<{ empleados: EmpleadoReporteDto[] }>('/reportes', { desde, hasta });
      this.empleados.set(r.empleados);
    } finally {
      this.cargando.set(false);
    }
  }

  /** "Comercial · Asesora Comercial · LPZ" */
  detalleDe(e: EmpleadoReporteDto): string {
    return [e.area, e.cargo, e.sucursal].filter((x): x is string => !!x).join(' · ');
  }

  horas(h: number): string {
    return Number.isInteger(h) ? String(h) : h.toFixed(1).replace('.', ',');
  }

  pct(parte: number, total: number): number {
    return total ? Math.round((100 * parte) / total) : 0;
  }

  /** La ficha de la persona en el mes que se esta mirando; el jefe va directo a vacaciones y permisos. */
  abrir(e: EmpleadoReporteDto): void {
    const [desde, hasta] = this.rango();
    void this.router.navigate(['/reportes/empleado', e.empleadoId], {
      queryParams: { desde, hasta, ...(this.esEmpresa() ? {} : { vista: 'vacaciones' }) },
    });
  }

  private resumir(dias: DiaReporteDto[]): ResumenFila {
    const r: ResumenFila = { puntual: 0, laborables: 0, retrasoMin: 0, faltas: 0, permisos: 0, horas: 0, esperadas: 0, porRevisar: 0, novedades: false };
    let incompletas = 0;
    for (const d of dias) {
      if (d.fecha > this.hoy) continue;
      r.horas += d.horasTrabajadas;
      r.esperadas += d.horasEsperadas;
      r.porRevisar += (d.delCelular ?? []).filter((c) => c.estado === 'por_revisar').length;
      if (d.permiso) {
        r.permisos++;
        continue;
      }
      if (!d.laborable || d.feriadoNombre) continue;
      r.laborables++;
      if (d.revisar) incompletas++;
      else if (d.nMarcas === 0) r.faltas++;
      else if (d.retrasoMin > 0) r.retrasoMin += d.retrasoMin;
      else r.puntual++;
    }
    r.horas = Math.round(r.horas * 10) / 10;
    r.esperadas = Math.round(r.esperadas * 10) / 10;
    r.novedades = r.retrasoMin > 0 || r.faltas > 0 || incompletas > 0 || r.porRevisar > 0;
    return r;
  }

  private celda(d: DiaReporteDto | undefined, c: DiaCab): Celda {
    if (!d || c.futuro) return { label: '', clase: 'fut', titulo: '' };
    return this.conCelular(d, this.base(d));
  }

  private base(d: DiaReporteDto): Celda {
    if (d.feriadoNombre) return { label: 'F', clase: 'fer', titulo: d.feriadoNombre };
    if (d.permiso) return { label: 'P', clase: 'perm', titulo: 'Permiso' };
    if (!d.laborable) return { label: '·', clase: 'libre', titulo: 'Descanso' };
    if (d.revisar) return { label: '!', clase: 'rev', titulo: 'Revisar: marcas incompletas' };
    if (d.nMarcas === 0) return { label: 'A', clase: 'aus', titulo: 'Ausente' };
    if (d.retrasoMin > 0) {
      return this.esEmpresa()
        ? { label: String(d.retrasoMin), clase: 'ret', titulo: `${d.retrasoMin} min de retraso` }
        : { label: 'R', clase: 'ret', titulo: 'Llegó tarde' };
    }
    return { label: '✓', clase: 'ok', titulo: 'Puntual' };
  }

  /** Marco desde el celular (ADR-066): anillo azul; mas grueso si falta revisarla. */
  private conCelular(d: DiaReporteDto, c: Celda): Celda {
    const cel = d.delCelular ?? [];
    if (!cel.length) return c;
    const revisar = cel.some((x) => x.estado === 'por_revisar');
    return {
      ...c,
      clase: `${c.clase} ${revisar ? 'cel-revisar' : 'cel'}`,
      titulo: `${c.titulo} · desde el celular${revisar ? ', falta revisarla' : ''}`,
    };
  }
}

function mesDe(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
