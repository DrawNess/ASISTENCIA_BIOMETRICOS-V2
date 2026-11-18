/**
 * Tipos y textos de los descuentos del mes (ADR-061): los comparten la pantalla de Descuentos y la
 * pestaña Descuentos de la página de cada persona (2026-10-20).
 */
import { horasTexto } from '../permisos/hora-extra-vista';

export type Estado = 'pendiente' | 'enviado' | 'error' | 'anulado' | 'fuera';

/** Un anticipo o prestamo que no se esta cobrando en el mes (ADR-064). */
export interface AvisoCobro {
  tipo: 'sin_mandar' | 'fuera';
  mes: string;
  empleadoId: number;
  nombre: string;
  adelantoId: number;
  cuotas: number;
  numero: number;
  monto: number;
  boleta: string | null;
  documento: string | null;
}

export interface Envio {
  estado: Estado;
  documento: string | null;
  enviado?: number | null;
  error: string | null;
  mes?: string;
  /** Atrasos e inasistencias mandados para acordar en el ERP (ADR-112): el descuento lo arma el ERP. */
  propuesta?: boolean;
}

/** Omision de marca o reincidencia en atrasos (2026-11-18): una alerta; nunca se descuenta sola. */
export interface AlertaReglamento {
  /** Los dias (omision) o los meses 'AAAA-MM' (reincidencia) que cuentan. */
  cuentan: string[];
  escalon: { veces: number; dias: number; articulo: string | null; destitucion: boolean } | null;
  /** Vinculado al ERP: RR.HH. la resuelve alla. */
  resuelveElErp: boolean;
  /** Sin ERP, RR.HH. eligio descontarla. */
  descontada: boolean;
  /** Los dias que se descuentan por ella (0 si no). */
  dias: number;
}

/** Los dias que se descuentan de una persona: atrasos, inasistencias y las alertas que RR.HH. eligio descontar. */
export function diasDescontados(p: Persona): number {
  return p.atrasos.final + p.inasistencias.final + (p.omisiones?.dias ?? 0) + (p.reincidencia?.dias ?? 0);
}

/** Si tiene una alerta del reglamento para mirar. */
export function tieneAlertas(p: Persona): boolean {
  return !!p.omisiones?.cuentan.length || !!(p.reincidencia?.cuentan.length && p.reincidencia.escalon);
}

export interface Concepto {
  calculados: number;
  ajuste: number | null;
  final: number;
  envio: Envio | null;
}

export interface SancionDia {
  fecha: string;
  tipo: 'atraso' | 'inasistencia_medio' | 'inasistencia_dia' | 'revisar' | 'sin_datos';
  minutos?: number;
}

export interface Persona {
  empleadoId: number;
  nombre: string;
  pin: string;
  sucursal: string;
  area: string | null;
  /** Para la tarjeta del directorio (2026-10-19). */
  cargo?: string | null;
  fotoUrl?: string | null;
  erpEmpleado: string | null;
  sinMarcas: boolean;
  sancion: {
    minutosAtraso: number;
    diasConAtraso: number;
    sancionAtrasos: number;
    inasistenciasMedioDia: number;
    inasistenciasDia: number;
    sancionInasistencias: number;
    paraRevisar: number;
    dias: SancionDia[];
  };
  atrasos: Concepto;
  inasistencias: Concepto;
  omisiones?: AlertaReglamento;
  reincidencia?: AlertaReglamento;
  motivoAjuste: string | null;
  /** Adelantos (cuotas 1) y prestamos (la cuota de este mes, ADR-062). */
  adelantos: Array<{ id: number; documentoErp: string; cuotas: number; numero: number; pendiente: number; envio: Envio | null }>;
  /** Horas extra del mes (ADR-070): aprobadas (van a la planilla), las que esperan a RRHH, y como fue el envio del mes al ERP. */
  horasExtra: { aprobadas: number; ponderadas: number; dias: number; pendientes: number; envio: Envio | null };
  /** Permisos sin goce y suspensiones del ERP, contados como la planilla (mes de 30, ADR-068). */
  sinGoce: Array<{ desde: string; hasta: string; dias: number; tipo: 'permiso' | 'suspension' }>;
  diasSinGoce: number;
  diasPagados: number;
  /**
   * Permisos sin goce por horas (ADR-096): las horas que descuenta la boleta (con los cruces del
   * mes de 30), una línea por permiso, y cómo fue el envío del mes al ERP (contrato E7).
   */
  horasSinGoce: number;
  lineasHorasSinGoce: Array<{ permisoId: number; fecha: string; desde: string; hasta: string; horas: number; motivo: string }>;
  horasSinGoceEnvio: Envio | null;
  /** La boleta del mes en el ERP, si ya se armo, con lo que ella resto. */
  boleta: {
    nombre: string;
    confirmada: boolean;
    diasPagados: number | null;
    diasSinGoce: number | null;
    horasSinGoce: number | null;
  } | null;
  /** Solo para el admin. */
  montos: { atrasos: number; inasistencias: number; sueldo: number } | null;
}

export interface Mes {
  mes: string;
  /** Lo pagado que no se esta cobrando (ADR-064). */
  avisos: AvisoCobro[];
  desde: string;
  hasta: string;
  ultimo: string;
  completo: boolean;
  conErp: boolean;
  /** Lo que no se pudo leer del ERP (las boletas, las suspensiones): sin eso no se manda (ADR-068). */
  sinLeer: string[];
  componentes: { atrasos: string; inasistencias: string; adelanto: string; prestamo: string };
  personas: Persona[];
}

export const TIPO_DIA: Record<SancionDia['tipo'], string> = {
  atraso: 'Atraso',
  inasistencia_medio: 'Medio día de inasistencia (más de 30 min tarde)',
  inasistencia_dia: 'Inasistencia (no vino)',
  revisar: 'Para revisar: marcas incompletas',
  sin_datos: 'Para revisar: nadie de la sucursal marcó ese día (¿el equipo?)',
};

export function diasTexto(n: number): string {
  return n.toLocaleString('es-BO', { maximumFractionDigits: 1 });
}

export function bs(n: number): string {
  return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "2026-10-14" → "14/10/2026". */
export function fechaCorta(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function mesActual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Si la persona tiene algo que mandar a su boleta este mes. */
export function mandable(p: Persona): boolean {
  return diasDescontados(p) > 0 || p.adelantos.length > 0 || p.horasExtra.aprobadas > 0;
}

/** Si la boleta del ERP resto otros dias sin goce que los de la app (ADR-068). */
export function boletaNoCoincide(p: Persona): boolean {
  return p.boleta?.diasSinGoce !== null && p.boleta?.diasSinGoce !== undefined && Math.abs(p.boleta.diasSinGoce - p.diasSinGoce) > 0.001;
}

export function rangosSinGoce(p: Persona): string {
  return p.sinGoce
    .map(
      (x) =>
        (x.desde === x.hasta ? fechaCorta(x.desde).slice(0, 5) : `${fechaCorta(x.desde).slice(0, 5)} al ${fechaCorta(x.hasta).slice(0, 5)}`) +
        (x.tipo === 'suspension' ? ' suspensión' : ''),
    )
    .join(', ');
}

export function etiquetaEnvio(e: Envio): string {
  if (e.propuesta && e.estado === 'enviado') return e.error ? 'para acordar en el ERP, con aviso' : 'para acordar en el ERP';
  if (e.propuesta && e.estado === 'anulado') return 'en cero en el ERP';
  if (e.estado === 'enviado') return e.error ? 'en la boleta, no se pudo cambiar' : 'en la boleta';
  if (e.estado === 'error') return 'error al mandar';
  if (e.estado === 'anulado') return 'anulado';
  if (e.estado === 'fuera') return 'quedó fuera de la boleta';
  return 'por mandar';
}

/** Las horas extra del mes: el ERP las guarda aunque le falte el sueldo de la persona (ADR-070). */
export function etiquetaHoras(e: Envio): string {
  if (e.estado === 'enviado') return e.error ? 'en el ERP, le falta el sueldo' : 'en la boleta';
  return etiquetaEnvio(e);
}

export function textoEnvio(e: Envio | null): string {
  if (!e) return '';
  if (e.propuesta && e.estado === 'enviado') return 'Para acordar en el ERP (Nómina → Descuentos del mes)';
  if (e.estado === 'enviado') return `${e.documento ?? 'En el ERP'}${e.error ? ' · no se pudo cambiar' : ''}`;
  if (e.estado === 'error') return 'Error';
  if (e.estado === 'anulado') return 'Anulado';
  if (e.estado === 'fuera') return 'Quedó fuera de la boleta';
  return '';
}

/** Cada concepto que ya viajó (o falló) al ERP, para la lista "En la planilla del ERP". */
export function enviosDe(p: Persona, mes: string): Array<{ concepto: string; envio: Envio; detalle: string }> {
  const lista: Array<{ concepto: string; envio: Envio; detalle: string }> = [];
  if (p.atrasos.envio && p.atrasos.envio.estado !== 'pendiente') lista.push({ concepto: 'Atrasos', envio: p.atrasos.envio, detalle: textoEnvio(p.atrasos.envio) });
  if (p.inasistencias.envio && p.inasistencias.envio.estado !== 'pendiente') {
    lista.push({ concepto: 'Inasistencias', envio: p.inasistencias.envio, detalle: textoEnvio(p.inasistencias.envio) });
  }
  for (const a of p.adelantos) {
    if (a.envio) {
      lista.push({
        concepto: a.cuotas > 1 ? `Préstamo, cuota ${a.numero} de ${a.cuotas}` : 'Anticipo',
        envio: a.envio,
        detalle: textoEnvio(a.envio) + (a.envio.mes && a.envio.mes !== mes ? ` (${a.envio.mes})` : ''),
      });
    }
  }
  if (p.horasExtra.envio && p.horasExtra.envio.estado !== 'pendiente') {
    lista.push({
      concepto: 'Horas extra',
      envio: p.horasExtra.envio,
      detalle: etiquetaHoras(p.horasExtra.envio) + (p.horasExtra.envio.enviado ? ` (${horasTexto(p.horasExtra.envio.enviado)})` : ''),
    });
  }
  return lista;
}

/** El punto de color de un envío: verde en la boleta, naranja con aviso, rojo con error. */
export function claseEnvioPunto(e: Envio): string {
  if (e.estado === 'enviado') return e.error ? 'dc-envio-aviso' : 'dc-envio-ok';
  if (e.estado === 'error') return 'dc-envio-malo';
  if (e.estado === 'fuera') return 'dc-envio-aviso';
  return '';
}
