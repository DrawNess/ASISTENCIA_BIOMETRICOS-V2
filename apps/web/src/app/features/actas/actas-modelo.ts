/** Las actas de RR.HH. (2026-10-20), como las manda GET /actas/... */

export interface FilaActaHoras {
  fecha: string;
  diaTexto: string;
  horarioRegular: string;
  horarioTrabajado: string;
  horas: number;
  horasTexto: string;
  tipo: string;
  factor: number;
  motivo: string;
  documento: string;
}

export interface SolicitudActa {
  id: number;
  fecha: string;
  diaTexto: string;
  estado: string;
  estadoTexto: string;
  horas: number;
  horasTexto: string;
  motivo: string;
  aprobada: boolean;
  incluida: boolean;
}

export interface ActaHorasExtraDto {
  titulo: string;
  solicitudes: SolicitudActa[];
  lugarFecha: string;
  mesRegularizado: string;
  periodo: string;
  trabajador: { nombre: string; ci: string; cargo: string; areaDepto: string; haberBasico: number | null };
  filas: FilaActaHoras[];
  totales: { laborables: { horas: number; texto: string }; festivos: { horas: number; texto: string } };
  calculo: {
    sueldo: number | null;
    diasMes: number;
    horasDia: number;
    valorHora: number;
    factorLaborable: number;
    valorExtra: number;
    montoLaborables: number;
    factorFestivo: number;
    valorFestivo: number;
    montoFestivos: number;
    total: number;
  };
  cuenta: { banco: string; numero: string; titular: string; tipo: string };
  firmas: { trabajador: string; gerente: string; gerenteCargo: string };
}

export interface ActaVacacionesDto {
  titulo: string;
  codigo: string;
  gestion: string;
  fechaElaboracion: string;
  colaborador: { nombre: string; ci: string; cargo: string; area: string; sucursal: string; ingreso: string; antiguedad: string; contrato: string; estado: string };
  antecedentes: { desde: string; hasta: string };
  resumen: Array<{ n: number; periodo: string; antiguedad: string; generados: string; saldoAnterior: string; total: string; gozados: string; saldo: string }>;
  totales: { generados: string; gozados: string; pendientes: string; corte: string };
  detalle: Array<{ n: number; gestion: string; inicio: string; fin: string; reincorporacion: string; dias: string; documento: string }>;
  saldo: string;
  /** Lo activo, lo prestado y las duodecimas por separado (ADR-106). */
  desglose: { activos: string; prestados: string | null; duodecimas: string };
  documentos: string[];
  firmas: { trabajador: string; gerente: string; gerenteCargo: string };
}

export function bs(n: number): string {
  return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function num(n: number, d = 2): string {
  return n.toLocaleString('es-BO', { minimumFractionDigits: 0, maximumFractionDigits: d });
}

/** Baja el Word del acta con la sesión del navegador. */
export async function descargarDocx(url: string, nombre: string): Promise<void> {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(`No se pudo generar el Word (${res.status})`);
  const blob = await res.blob();
  const objeto = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objeto;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(objeto);
}

export function mesActual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
