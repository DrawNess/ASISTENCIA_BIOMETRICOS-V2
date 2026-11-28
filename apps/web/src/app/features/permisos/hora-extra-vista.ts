import type { Paso } from './permiso-camino';
import { diaMes, haceCuanto, type EstiloTipo, type Pill } from './permiso-vista';

/**
 * Horas extra en Solicitudes (ADR-070): lo que cada fila necesita para
 * pintarse igual que un permiso o un anticipo — su ícono, su camino (Pedido,
 * RR.HH., Planilla), su estado y una línea de en qué va.
 */

export type EstadoHoraExtra = 'solicitada' | 'aprobada_jefe' | 'aprobada' | 'rechazada' | 'cancelada';
export type TipoDiaExtra = 'laborable' | 'descanso' | 'feriado';

export interface HoraExtraDto {
  id: number;
  empleadoId: number;
  /** fotoUrl: la foto de perfil (con ?v=); null si no tiene. */
  empleado: { nombre: string; area: string | null; sucursal: string; fotoUrl?: string | null };
  fecha: string;
  tipo: TipoDiaExtra;
  tipoTexto: string;
  factor: number;
  horasMarcadas: number;
  horasPedidas: number;
  horasAprobadas: number | null;
  /** Las que valen: aprobadas si ya se resolvió, pedidas mientras espera. */
  horas: number;
  motivo: string;
  nota: string | null;
  estado: EstadoHoraExtra;
  estadoTexto: string;
  rechazoMotivo: string | null;
  montoEstimado: number | null;
  solicitadoPor: string;
  resueltoPor: string | null;
  resueltoEn: string | null;
  creado: string;
  /** Pedida y todavía sin la autorización del jefe de área (2026-10-20). */
  esperaJefe: boolean;
  aprobadaJefePor: string | null;
  aprobadaJefeEn: string | null;
  puede: { cancelar: boolean; aprobar: boolean; rechazar: boolean; aprobarJefe: boolean; rechazarJefe: boolean };
}

/** GET /horas-extra/dias: un día del mes con horas de más, y qué se puede pedir. */
export interface DiaHoraExtraDto {
  fecha: string;
  tipo: TipoDiaExtra;
  tipoTexto: string;
  factor: number;
  horasTrabajadas: number;
  horasMarcadas: number;
  horasPedibles: number;
  montoEstimado: number | null;
  motivoNo: string | null;
  puedePedir: boolean;
  solicitud: HoraExtraDto | null;
}

export interface ReglasHorasExtra {
  diasMes: number;
  horasDia: number;
  recargoExtra: number;
  recargoDescanso: number;
  topeDiaHoras: number;
  topeAplicaFestivos: boolean;
  /** El tope corta el sábado (ADR-132, desde el 28/11). */
  topeAplicaSabado?: boolean;
  minimoMin: number;
  redondeoMin: number;
  plazoDias: number;
  soloDespuesSalida: boolean;
  aprobacionJefe: boolean;
}

export const ESTILO_HORA_EXTRA: EstiloTipo = { nombre: 'Horas extra', icono: 'pi-clock', fondo: '#e3edff', color: '#0b4db5' };

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "9 oct" desde una fecha de calendario (YYYY-MM-DD), sin pasar por la zona horaria. */
export function diaMesFecha(fecha: string): string {
  const d = Number(fecha.slice(8, 10));
  const m = Number(fecha.slice(5, 7));
  return Number.isFinite(d) && m >= 1 && m <= 12 ? `${d} ${MESES_CORTOS[m - 1]}` : fecha;
}

/** "1 h 30 min", "45 min", "2 h". */
export function horasTexto(h: number): string {
  const min = Math.round(h * 60);
  const hh = Math.floor(min / 60);
  const mm = min % 60;
  if (hh === 0) return `${mm} min`;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

export function bsHoras(n: number): string {
  return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "9 oct · 45 min" (o "9 oct · 30 min de 45 pedidos" si RR.HH. aprobó menos). */
export function lineaHoras(h: HoraExtraDto): string {
  const base = `${diaMesFecha(h.fecha)} · ${horasTexto(h.horas)}`;
  if (h.estado === 'aprobada' && h.horasAprobadas !== null && h.horasAprobadas < h.horasPedidas) {
    return `${base} de ${horasTexto(h.horasPedidas)} pedidas`;
  }
  return base;
}

/** El camino en chico: Pedido → Jefe (si autoriza antes, 2026-10-20) → RR.HH. → Planilla. */
export function pasosHoraExtra(estado: EstadoHoraExtra, conJefe = false): Paso[] {
  const pedido: Paso = { etiqueta: 'Pedido', estado: 'hecho', icono: 'pi-check' };
  const jefeHecho: Paso = { etiqueta: 'Jefe', estado: 'hecho', icono: 'pi-check' };
  if (estado === 'cancelada') return [pedido, { etiqueta: 'Cancelado', estado: 'cortado', icono: 'pi-ban' }];
  if (estado === 'rechazada') return [pedido, { etiqueta: conJefe ? 'Jefe' : 'RR.HH.', estado: 'cortado', icono: 'pi-times' }];
  if (estado === 'aprobada') {
    return [pedido, ...(conJefe ? [jefeHecho] : []), { etiqueta: 'RR.HH.', estado: 'hecho', icono: 'pi-check' }, { etiqueta: 'Planilla', estado: 'actual', icono: 'pi-clock' }];
  }
  if (estado === 'aprobada_jefe') {
    return [pedido, jefeHecho, { etiqueta: 'RR.HH.', estado: 'actual', icono: 'pi-clock' }, { etiqueta: 'Planilla', estado: 'pendiente', icono: 'pi-circle' }];
  }
  if (conJefe) {
    return [pedido, { etiqueta: 'Jefe', estado: 'actual', icono: 'pi-clock' }, { etiqueta: 'RR.HH.', estado: 'pendiente', icono: 'pi-circle' }, { etiqueta: 'Planilla', estado: 'pendiente', icono: 'pi-circle' }];
  }
  return [pedido, { etiqueta: 'RR.HH.', estado: 'actual', icono: 'pi-clock' }, { etiqueta: 'Planilla', estado: 'pendiente', icono: 'pi-circle' }];
}

const AMARILLO = { fondo: '#fff1bf', color: '#7a5600' };

export function pillHoraExtra(estado: EstadoHoraExtra, meToca = false, esperaJefe = false): Pill {
  if ((estado === 'solicitada' || estado === 'aprobada_jefe') && meToca) return { texto: 'Esperando tu aprobación', ...AMARILLO };
  switch (estado) {
    case 'solicitada':
      return { texto: esperaJefe ? 'Esperando al jefe de área' : 'Esperando a RR.HH.', ...AMARILLO };
    case 'aprobada_jefe':
      return { texto: 'Autorizada por el jefe: con RR.HH.', ...AMARILLO };
    case 'aprobada':
      return { texto: 'Aprobada: va a la planilla', fondo: '#ddf3dd', color: '#2e7d32' };
    case 'rechazada':
      return { texto: 'Rechazada', fondo: '#fdecec', color: '#b3261e' };
    default:
      return { texto: 'Cancelada', fondo: '#f1f3f7', color: '#6e6d73' };
  }
}

/** "Con RR.HH. hace 2 h", "Aprobada el 13 oct: va a la planilla de octubre"… */
export function lineaHoraExtra(h: HoraExtraDto): string {
  switch (h.estado) {
    case 'solicitada':
      return h.esperaJefe ? `Con el jefe de área ${haceCuanto(h.creado)}` : `Con RR.HH. ${haceCuanto(h.creado)}`;
    case 'aprobada_jefe':
      return `Autorizada por ${h.aprobadaJefePor ?? 'el jefe'}${h.aprobadaJefeEn ? ` el ${diaMes(h.aprobadaJefeEn)}` : ''}: con RR.HH.`;
    case 'aprobada':
      return `${h.resueltoEn ? `Aprobada el ${diaMes(h.resueltoEn)}` : 'Aprobada'}${h.nota ? `: “${h.nota}”` : ': va a la planilla del mes'}`;
    case 'rechazada':
      return `Rechazada por RR.HH.${h.rechazoMotivo ? `: “${h.rechazoMotivo}”` : ''}`;
    default:
      return 'Solicitud cancelada';
  }
}

/** En qué grupo de "Mis solicitudes" va. */
export function grupoHoraExtra(estado: EstadoHoraExtra): 'En trámite' | 'Aprobadas' | 'Rechazadas' | 'Canceladas' {
  if (estado === 'solicitada' || estado === 'aprobada_jefe') return 'En trámite';
  if (estado === 'rechazada') return 'Rechazadas';
  if (estado === 'cancelada') return 'Canceladas';
  return 'Aprobadas';
}

/** El factor como lo entiende la gente: "al doble", "al triple", "×1,5". */
export function factorTexto(factor: number): string {
  if (factor === 2) return 'al doble';
  if (factor === 3) return 'al triple';
  return `×${factor.toLocaleString('es-BO', { maximumFractionDigits: 2 })}`;
}
