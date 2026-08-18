/** Tipos compartidos de turnos y horarios (F3). */
export interface BloqueDto {
  id?: number;
  orden?: number;
  horaInicio: string;
  horaFin: string;
}
export interface TurnoDto {
  id: number;
  nombre: string;
  bloques: BloqueDto[];
  _count?: { horarioDias: number; patronDias: number };
}
export interface HorarioDiaDto {
  diaSemana: number;
  turnoId: number | null;
  turno: { id: number; nombre: string; bloques?: BloqueDto[] } | null;
}
export interface HorarioSemanalDto {
  id: number;
  nombre: string;
  esDefault: boolean;
  dias: HorarioDiaDto[];
  _count?: { empleadoHorarios: number; sucursales: number; dispositivos: number };
}
export interface PatronDiaDto {
  indice: number;
  turnoId: number | null;
  turno: { id: number; nombre: string } | null;
}
export interface PatronDto {
  id: number;
  nombre: string;
  largoDias: number;
  dias: PatronDiaDto[];
  _count?: { empleadoHorarios: number };
}
export interface AsignacionDto {
  id: number;
  desde: string;
  hasta: string | null;
  horario: { id: number; nombre: string } | null;
  patron: { id: number; nombre: string } | null;
  patronAncla: string | null;
}

export const DIAS_SEMANA = ['Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab', 'Dom'];

/** Duración total de un turno en horas (soporta cruce de medianoche). */
export function horasTurno(bloques: BloqueDto[]): number {
  let min = 0;
  for (const b of bloques) {
    const ini = aMin(b.horaInicio);
    let fin = aMin(b.horaFin);
    if (fin <= ini) fin += 1440;
    min += fin - ini;
  }
  return Math.round((min / 60) * 100) / 100;
}
function aMin(h: string): number {
  const [hh = 0, mm = 0] = h.split(':').map(Number);
  return hh * 60 + mm;
}
