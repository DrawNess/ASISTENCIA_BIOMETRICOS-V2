import type { DiaReporteDto, EmpleadoReporteDto } from '../../core/api.service';

/**
 * Lo que comparten el Timesheet en pantalla y su hoja para imprimir (ADR-087, ADR-089):
 * el mes dia por dia, la celda de cada dia, el resumen de cada persona y los grupos por
 * area. Funciones puras: las dos pantallas muestran exactamente lo mismo.
 */

export interface Celda {
  label: string;
  clase: string;
  titulo: string;
}

/** Lo que resume la fila de una persona, con los mismos dias que muestran las celdas. */
export interface ResumenFila {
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

export interface Fila {
  emp: EmpleadoReporteDto;
  celdas: Celda[];
  resumen: ResumenFila;
}

export interface Grupo {
  area: string;
  color: string | null;
  filas: Fila[];
  puntualidad: number;
  retrasoMin: number;
  faltas: number;
}

export interface DiaCab {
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

export function mesDe(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** La fecha local, no la UTC (de noche cambiaria de dia antes de tiempo). */
export function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Octubre 2026" */
export function mesTexto(mes: string): string {
  const [a = 2026, m = 1] = mes.split('-').map(Number);
  const nombre = MESES[m - 1] ?? '';
  return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${a}`;
}

/** Del 1 al ultimo dia del mes, o hasta hoy si el mes esta en curso: lo que falta no es falta. */
export function rangoDe(mes: string, hoy: string): [string, string] {
  const [a = 2026, m = 1] = mes.split('-').map(Number);
  const fin = `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`;
  return [`${mes}-01`, fin > hoy ? hoy : fin];
}

/** Los feriados del mes salen de los dias del reporte (cualquier persona los trae). */
export function feriadosDe(empleados: EmpleadoReporteDto[]): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const e of empleados) for (const d of e.dias) if (d.feriadoNombre) mapa.set(d.fecha, d.feriadoNombre);
  return mapa;
}

/** Del 1 al ultimo dia del mes, con la letra del dia de la semana y si es libre, hoy o futuro. */
export function diasDelMes(mes: string, hoy: string, feriados: Map<string, string>): DiaCab[] {
  const [a = 2026, m = 1] = mes.split('-').map(Number);
  const n = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => {
    const dia = i + 1;
    const fecha = `${mes}-${String(dia).padStart(2, '0')}`;
    const dow = new Date(Date.UTC(a, m - 1, dia)).getUTCDay();
    const feriado = feriados.get(fecha) ?? null;
    return { dia, fecha, letra: LETRAS[dow] ?? '', libre: dow === 0 || !!feriado, hoy: fecha === hoy, futuro: fecha > hoy, feriado };
  });
}

export function resumir(dias: DiaReporteDto[], hoy: string): ResumenFila {
  const r: ResumenFila = { puntual: 0, laborables: 0, retrasoMin: 0, faltas: 0, permisos: 0, horas: 0, esperadas: 0, porRevisar: 0, novedades: false };
  let incompletas = 0;
  for (const d of dias) {
    if (d.fecha > hoy) continue;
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

/**
 * La celda de un dia. `conMinutos`: RR.HH. ve los minutos de retraso; el jefe de area solo
 * "R", llego tarde (ADR-086). Marco desde el celular (ADR-066): anillo azul, mas grueso si
 * falta revisarla.
 */
export function celdaDe(d: DiaReporteDto | undefined, c: DiaCab, conMinutos: boolean): Celda {
  if (!d || c.futuro) return { label: '', clase: 'fut', titulo: '' };
  const base = conTolerancia(celdaBase(d, conMinutos), d);
  const cel = d.delCelular ?? [];
  if (!cel.length) return base;
  const revisar = cel.some((x) => x.estado === 'por_revisar');
  return {
    ...base,
    clase: `${base.clase} ${revisar ? 'cel-revisar' : 'cel'}`,
    titulo: `${base.titulo} · desde el celular${revisar ? ', falta revisarla' : ''}`,
  };
}

/** El dia con tolerancia de RR.HH. (ADR-134) lo dice al pasar el mouse. */
function conTolerancia(c: Celda, d: DiaReporteDto): Celda {
  const t = d.tolerancia;
  if (!t || !d.laborable || d.nMarcas === 0) return c;
  return { ...c, titulo: `${c.titulo} · tolerancia${t.minutos === null ? ' de todo el día' : ` de ${t.minutos} min`}: ${t.motivo}` };
}

function celdaBase(d: DiaReporteDto, conMinutos: boolean): Celda {
  if (d.feriadoNombre) return { label: 'F', clase: 'fer', titulo: d.feriadoNombre };
  if (d.asueto?.diaCompleto) return { label: 'AS', clase: 'fer', titulo: `Asueto: ${d.asueto.detalle ?? d.asueto.nombre}` };
  if (d.permiso) return { label: 'P', clase: 'perm', titulo: 'Permiso' };
  if (!d.laborable) return { label: '·', clase: 'libre', titulo: 'Descanso' };
  if (d.revisar) return { label: '!', clase: 'rev', titulo: 'Revisar: marcas incompletas' };
  if (d.nMarcas === 0) return { label: 'A', clase: 'aus', titulo: 'Ausente' };
  if (d.retrasoMin > 0) {
    return conMinutos ? { label: String(d.retrasoMin), clase: 'ret', titulo: `${d.retrasoMin} min de retraso` } : { label: 'R', clase: 'ret', titulo: 'Llegó tarde' };
  }
  return { label: '✓', clase: 'ok', titulo: 'Puntual' };
}

export function filaDe(emp: EmpleadoReporteDto, dias: DiaCab[], hoy: string, conMinutos: boolean): Fila {
  const porFecha = new Map(emp.dias.map((d) => [d.fecha, d]));
  return { emp, celdas: dias.map((c) => celdaDe(porFecha.get(c.fecha), c, conMinutos)), resumen: resumir(emp.dias, hoy) };
}

/** Por area, en orden alfabetico, con los subtotales del grupo. */
export function agrupar(filas: Fila[]): Grupo[] {
  const porArea = new Map<string, Fila[]>();
  for (const f of filas) {
    const k = f.emp.area ?? 'Sin área';
    porArea.set(k, [...(porArea.get(k) ?? []), f]);
  }
  return [...porArea.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'es'))
    .map(([area, lista]) => grupoDe(area, lista[0]?.emp.areaColor ?? null, lista));
}

/** Un grupo con sus subtotales, la gente en orden alfabetico: un area o una hoja para firmar (ADR-133). */
export function grupoDe(area: string, color: string | null, lista: Fila[]): Grupo {
  const orden = [...lista].sort((x, y) => x.emp.nombre.localeCompare(y.emp.nombre, 'es'));
  const puntual = orden.reduce((s, f) => s + f.resumen.puntual, 0);
  const lab = orden.reduce((s, f) => s + f.resumen.laborables, 0);
  return {
    area,
    color,
    filas: orden,
    puntualidad: pct(puntual, lab),
    retrasoMin: orden.reduce((s, f) => s + f.resumen.retrasoMin, 0),
    faltas: orden.reduce((s, f) => s + f.resumen.faltas, 0),
  };
}

export function pct(parte: number, total: number): number {
  return total ? Math.round((100 * parte) / total) : 0;
}

export function horasTexto(h: number): string {
  return Number.isInteger(h) ? String(h) : h.toFixed(1).replace('.', ',');
}

/** Debajo del nombre va solo el cargo (el area ya es el grupo); sin cargo, la sucursal. */
export function cargoDe(e: EmpleadoReporteDto): string {
  return e.cargo?.trim() || e.sucursal;
}
