import type { Paso } from './permiso-camino';
import { diaMes, haceCuanto, type EstiloTipo, type Pill } from './permiso-vista';

/**
 * Anticipos y préstamos en Solicitudes (ADR-063): lo que cada fila necesita
 * para pintarse igual que un permiso — su ícono, su camino (Pedido, RR.HH.,
 * Pagado, Descontado), su estado y una línea de en qué va.
 */

export type EstadoAdelanto = 'solicitado' | 'aprobado' | 'pagado' | 'descontado' | 'rechazado' | 'cancelado' | 'anulado';

export interface AdelantoDto {
  id: number;
  /** fotoUrl: la foto de perfil (con ?v=); null si no tiene. */
  empleado: { id: number; nombre: string; area: string | null; sucursal: string; fotoUrl?: string | null };
  monto: number;
  /** 1 = anticipo; 2 o más = préstamo en cuotas mensuales (ADR-062). */
  cuotas: number;
  cuota: number;
  ultima: number;
  motivo: string;
  estado: EstadoAdelanto;
  estadoTexto: string;
  creado: string;
  resueltoPor: string | null;
  resueltoEn: string | null;
  rechazoMotivo: string | null;
  devuelto: number;
  pagadoEn: string | null;
  descontadoEn: string | null;
  /** La carta firmada (ADR-102): cuando y quien la subio; null si todavia falta. */
  carta?: { subidaEn: string; nombre: string; mime: string; tamano: number; por: string } | null;
  erp: {
    documento: string | null;
    estado: string | null;
    envio: 'pendiente' | 'error' | 'enviado';
    error: string | null;
    /** Lo que dijo el ERP antes de pagar (ADR-068): Tesorería, desde ADR-101; null en un ERP sin esa pantalla. */
    contabilidad: 'Por aprobar' | 'Aprobado' | 'Observado' | 'Rechazado' | null;
    nota: string | null;
    /** Lo que RRHH le respondió a Tesorería cuando lo observó. */
    respuesta: { texto: string; por: string; en: string | null } | null;
  } | null;
  /** Solo en la lista de RRHH: lo que debe hoy y si entra en el tope. */
  debe?: number;
  limite?: 'dentro' | 'pasa' | null;
  motivoLimite?: string | null;
  tope?: number;
  disponible?: number;
}

const ESTILO_ANTICIPO: EstiloTipo = { nombre: 'Anticipo', icono: 'pi-wallet', fondo: '#e6f6ec', color: '#1f7a43' };
const ESTILO_PRESTAMO: EstiloTipo = { nombre: 'Préstamo', icono: 'pi-money-bill', fondo: '#fff1e0', color: '#a35a00' };

export function estiloAdelanto(a: Pick<AdelantoDto, 'cuotas'>): EstiloTipo {
  return a.cuotas > 1 ? ESTILO_PRESTAMO : ESTILO_ANTICIPO;
}

export function bs(n: number): string {
  return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "Bs 800,00" o "Bs 1.000,00 · 2 cuotas de Bs 500,00" */
export function montoTexto(a: Pick<AdelantoDto, 'monto' | 'cuotas' | 'cuota'>): string {
  return a.cuotas > 1 ? `${bs(a.monto)} · ${a.cuotas} cuotas de ${bs(a.cuota)}` : bs(a.monto);
}

/** El camino en chico: Pedido → RR.HH. → Pago → Descuento (el detalle lo dice largo). */
export function pasosAdelanto(estado: EstadoAdelanto, contabilidad?: string | null): Paso[] {
  const pedido: Paso = { etiqueta: 'Pedido', estado: 'hecho', icono: 'pi-check' };
  if (estado === 'cancelado') return [pedido, { etiqueta: 'Cancelado', estado: 'cortado', icono: 'pi-ban' }];
  if (estado === 'rechazado') return [pedido, { etiqueta: 'RR.HH.', estado: 'cortado', icono: 'pi-times' }];
  if (estado === 'anulado' && contabilidad === 'Rechazado')
    return [pedido, { etiqueta: 'RR.HH.', estado: 'hecho', icono: 'pi-check' }, { etiqueta: 'Tesorería', estado: 'cortado', icono: 'pi-times' }];
  if (estado === 'anulado') return [pedido, { etiqueta: 'RR.HH.', estado: 'hecho', icono: 'pi-check' }, { etiqueta: 'Anulado', estado: 'cortado', icono: 'pi-ban' }];
  const orden: EstadoAdelanto[] = ['solicitado', 'aprobado', 'pagado', 'descontado'];
  const i = orden.indexOf(estado);
  const paso = (etiqueta: string, n: number): Paso =>
    i >= n ? { etiqueta, estado: 'hecho', icono: 'pi-check' } : i === n - 1 ? { etiqueta, estado: 'actual', icono: 'pi-clock' } : { etiqueta, estado: 'pendiente', icono: 'pi-clock' };
  return [pedido, paso('RR.HH.', 1), paso('Pago', 2), paso('Descuento', 3)];
}

const AMARILLO = { fondo: '#fff1bf', color: '#7a5600' };
const AZUL = { fondo: '#e3edff', color: '#0b4db5' };

/**
 * El estado, con lo que dijo el ERP mientras falta pagar (ADR-068). Lo aprobado
 * por RR.HH. va directo a Tesorería (ADR-101): ya en el ERP, espera su pago.
 */
export function pillAdelanto(estado: EstadoAdelanto, meToca = false, contabilidad?: string | null, sinCarta = false): Pill {
  // Sin la carta firmada no se aprueba (ADR-102): eso es lo que falta, para quien lo pidió y para RR.HH.
  if (estado === 'solicitado' && sinCarta) return { texto: 'Falta la carta firmada', fondo: '#ffe3cc', color: '#8a3b00' };
  if (estado === 'solicitado' && meToca) return { texto: 'Esperando tu aprobación', ...AMARILLO };
  if (estado === 'aprobado' && contabilidad === 'Observado') return { texto: 'Observado por Tesorería', fondo: '#ffe3cc', color: '#8a3b00' };
  if (estado === 'aprobado' && contabilidad) return { texto: 'Espera a Tesorería', ...AMARILLO };
  if (estado === 'anulado' && contabilidad === 'Rechazado') return { texto: 'Rechazado por Tesorería', fondo: '#fdecec', color: '#b3261e' };
  switch (estado) {
    case 'solicitado':
      return { texto: 'Esperando a RR.HH.', ...AMARILLO };
    case 'aprobado':
      return { texto: 'Aprobado, falta pagar', ...AZUL };
    case 'pagado':
      return { texto: 'Pagado, falta descontar', ...AZUL };
    case 'descontado':
      return { texto: 'Descontado', fondo: '#ddf3dd', color: '#2e7d32' };
    case 'rechazado':
      return { texto: 'Rechazado', fondo: '#fdecec', color: '#b3261e' };
    case 'anulado':
      return { texto: 'Anulado en el ERP', fondo: '#f1f3f7', color: '#6e6d73' };
    default:
      return { texto: 'Cancelado', fondo: '#f1f3f7', color: '#6e6d73' };
  }
}

/** "Con RR.HH. hace 2 h", "Aprobado el 6 oct", "Descontado Bs 500,00 de Bs 1.000,00"… */
export function lineaAdelanto(a: AdelantoDto): string {
  switch (a.estado) {
    case 'solicitado':
      // Sin la carta firmada no se aprueba (ADR-102)
      return a.carta === null ? 'Falta la carta firmada: descárgala, fírmala y súbela' : `Con RR.HH. ${haceCuanto(a.creado)}`;
    case 'aprobado':
      if (a.erp?.contabilidad === 'Observado') return `Tesorería lo observó${a.erp.nota ? `: “${a.erp.nota}”` : ''}`;
      if (a.erp?.contabilidad && a.erp.respuesta) return 'RR.HH. respondió: lo revisa Tesorería de nuevo';
      if (a.erp?.contabilidad) return 'Aprobado por RR.HH.: lo paga Tesorería';
      return a.resueltoEn ? `Aprobado el ${diaMes(a.resueltoEn)}: falta pagar` : 'Aprobado: falta pagar';
    case 'pagado':
      return a.devuelto > 0 ? `Descontado ${bs(a.devuelto)} de ${bs(a.monto)}` : 'Se descuenta en la planilla';
    case 'descontado':
      return a.descontadoEn ? `Descontado el ${diaMes(a.descontadoEn)}` : 'Descontado';
    case 'rechazado':
      return `Rechazado por RR.HH.${a.rechazoMotivo ? `: “${a.rechazoMotivo}”` : ''}`;
    case 'anulado':
      return a.erp?.contabilidad === 'Rechazado' ? `Rechazado por Tesorería${a.erp.nota ? `: “${a.erp.nota}”` : ''}` : 'Anulado en el ERP';
    default:
      return 'Solicitud cancelada';
  }
}

/** En qué grupo de "Mis solicitudes" va. */
export function grupoAdelanto(estado: EstadoAdelanto): 'En trámite' | 'Aprobadas' | 'Rechazadas' | 'Canceladas' {
  if (estado === 'solicitado') return 'En trámite';
  if (estado === 'rechazado') return 'Rechazadas';
  if (estado === 'cancelado' || estado === 'anulado') return 'Canceladas';
  return 'Aprobadas';
}
