/** Tipos y etiquetas del modulo de vacaciones (ADR-022). */

export type AlertaVacacion =
  | 'sin_fecha_ingreso'
  | 'acumulacion'
  | 'saldo_negativo'
  | 'primer_anio'
  | 'fraccionamiento'
  | 'medias_jornadas';

export interface GestionDto {
  numero: number;
  desde: string;
  hasta: string;
  antiguedad: number;
  ganados: number;
  cerrada: boolean;
  tomados: number;
  periodos: number;
  diasMediaJornada: number;
  ajustes: number;
  usados: number;
  quedan: number;
}

export interface ResumenVacacionesDto {
  fechaIngreso: string | null;
  antiguedad: { anios: number; meses: number } | null;
  gestiones: GestionDto[];
  enCurso: GestionDto | null;
  ganados: number;
  tomados: number;
  ajustes: number;
  tomadosPrevios: number;
  ajustesAFavor: number;
  inicial: { ganados: number; usados: number; quedan: number } | null;
  adelanto: number;
  saldo: number;
  gestionesSinTomar: number;
  proporcionalEnCurso: number;
  alertas: AlertaVacacion[];
}

export interface ConfigVacacionesDto {
  diasHabiles: 'horario' | 'lunes_viernes';
  permitirAdelanto: boolean;
  alertaGestiones: number;
  cruceAlCumplir: boolean;
}

export interface ConsumoDto {
  id: number;
  tipo: 'vacacion' | 'a_cuenta_vacacion';
  desde: string;
  hasta: string;
  medioDia: boolean;
  motivo: string;
  aprobadoEn: string | null;
  diasHabiles: number;
  dias: number;
}

export type TipoAjuste = 'tomada_previa' | 'saldo_inicial' | 'correccion' | 'compensacion';

export interface AjusteDto {
  id: number;
  gestion: number | null;
  dias: number;
  tipo: TipoAjuste;
  motivo: string;
  creado: string;
  por: { nombreCompleto: string | null; email: string };
}

export interface DetalleVacacionDto {
  empleado: {
    id: number;
    pin: string;
    nombre: string;
    sucursal: { codigo: string; nombre: string };
    area: { nombre: string; color: string | null } | null;
    fotoUrl: string | null;
    cargo: string | null;
  };
  config: ConfigVacacionesDto;
  resumen: ResumenVacacionesDto;
  consumos: ConsumoDto[];
  ajustes: AjusteDto[];
}

export interface FilaTableroDto {
  empleadoId: number;
  pin: string;
  nombre: string;
  sucursal: string;
  area: string | null;
  areaColor: string | null;
  fotoUrl: string | null;
  cargo: string | null;
  fechaIngreso: string | null;
  antiguedad: { anios: number; meses: number } | null;
  ganados: number;
  tomados: number;
  ajustes: number;
  tomadosPrevios: number;
  ajustesAFavor: number;
  saldo: number;
  gestionesSinTomar: number;
  proximaGestion: { numero: number; cierra: string; dias: number } | null;
  deVacacionHoy: boolean;
  alertas: AlertaVacacion[];
}

export interface TableroDto {
  hoy: string;
  totales: {
    personas: number;
    diasPendientes: number;
    conAcumulacion: number;
    deVacacionHoy: number;
    sinFechaIngreso: number;
  };
  filas: FilaTableroDto[];
}

export interface PreviaDto {
  aplica: boolean;
  diasHabiles?: number;
  solapamientos?: string[];
  dias?: number;
  saldoActual?: number;
  saldoDespues?: number;
  periodo?: number;
  diasMediaJornadaDespues?: number;
  bloqueos?: string[];
  avisos?: string[];
}

export interface FilaImportadaDto {
  fila: number;
  id: string;
  sucursal: string;
  nombre: string;
  empleadoId: number | null;
  cambios: Record<string, { antes: unknown; despues: unknown }>;
  error: string | null;
}

export interface ImportacionDto {
  aplicado: boolean;
  resumen: {
    total: number;
    conCambios: number;
    sinCambios: number;
    noEncontrados: number;
    conError: number;
  };
  filas: FilaImportadaDto[];
}

export interface BrechaFilaDto {
  grupo: string;
  mujeres: { personas: number; promedio: number | null };
  hombres: { personas: number; promedio: number | null };
  otros: number;
  brechaPct: number | null;
}

export interface BrechaDto {
  por: 'cargo' | 'area';
  sinDatos: number;
  total: BrechaFilaDto;
  filas: BrechaFilaDto[];
}

export const TIPO_AJUSTE: { value: TipoAjuste; label: string; resta: boolean }[] = [
  { value: 'tomada_previa', label: 'Dias tomados (vacacion fuera del sistema)', resta: true },
  { value: 'saldo_inicial', label: 'Saldo a favor con el que arranca', resta: false },
  { value: 'correccion', label: 'Correccion a favor (suma dias)', resta: false },
  { value: 'compensacion', label: 'Dias pagados al retiro', resta: true },
];

export const TIPO_AJUSTE_LABEL: Record<TipoAjuste, string> = Object.fromEntries(
  TIPO_AJUSTE.map((t) => [t.value, t.label]),
) as Record<TipoAjuste, string>;

export const CAMPO_IMPORTADO: Record<string, string> = {
  ci: 'CI',
  cargo: 'Cargo',
  fechaIngreso: 'Fecha de ingreso',
  genero: 'Genero',
  salarioBasico: 'Salario basico',
};

/** Texto corto de una alerta para la tabla y el detalle. */
export function textoAlerta(a: AlertaVacacion, fila?: { gestionesSinTomar: number }): string {
  switch (a) {
    case 'sin_fecha_ingreso':
      return 'Falta fecha de ingreso';
    case 'acumulacion':
      return `${fila?.gestionesSinTomar ?? 2} gestiones sin tomar`;
    case 'saldo_negativo':
      return 'Adelanto (saldo negativo)';
    case 'primer_anio':
      return 'Primer anio en curso';
    case 'fraccionamiento':
      return 'Mas de 3 periodos en la gestion';
    case 'medias_jornadas':
      return 'Tope de medias jornadas superado';
  }
}

export function severidadAlerta(a: AlertaVacacion): 'danger' | 'warn' | 'secondary' {
  if (a === 'acumulacion' || a === 'saldo_negativo') return 'danger';
  if (a === 'primer_anio') return 'secondary';
  return 'warn';
}

/** "4 anios 6 m" / "8 meses" */
export function textoAntiguedad(a: { anios: number; meses: number } | null): string {
  if (!a) return '—';
  if (a.anios === 0) return `${a.meses} ${a.meses === 1 ? 'mes' : 'meses'}`;
  return `${a.anios} ${a.anios === 1 ? 'anio' : 'anios'}${a.meses ? ` ${a.meses} m` : ''}`;
}

/** 12 -> "12", 12.5 -> "12,5" */
export function dias(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
}

/** "2026-03-15" -> "15/03/2026" sin pasar por Date (evita el corrimiento de zona). */
export function fechaCorta(iso: string | null | undefined, conAnio = true): string {
  if (!iso) return '—';
  const d = iso.slice(8, 10);
  const m = iso.slice(5, 7);
  return conAnio ? `${d}/${m}/${iso.slice(0, 4)}` : `${d}/${m}`;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "2026-03-15" -> "mar 2026" */
export function mesAnio(iso: string): string {
  return `${MESES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

export function iniciales(nombre: string): string {
  const partes = nombre.split(/[\s.]+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
}
