import { CAMPO_ERP_DE_SENSIBLE } from '@asistencia/domain';
import type { PrismaService } from '../prisma/prisma.service';
import { config } from '../config';

/** La configuracion de la integracion en la tabla `ajuste` (ADR-047 a 051). */
export const CLAVE_AJUSTE_ERP = 'integracion.erpnext';

export interface AjusteErp {
  activa: boolean;
  compania: string | null;
  /** Traer los cambios del ERP solo, cada tanto (fase 1b). */
  automatico: boolean;
  /** Mandar las marcas al ERP: todo el historial y las nuevas (fase 2). */
  marcas: boolean;
  /** Mandar el dia calculado al ERP como asistencia (fase 3). */
  asistencia: boolean;
  /** Mandar los permisos aprobados al ERP como licencias (fase 4). */
  permisos: boolean;
  /** Mandar el saldo de vacaciones al ERP como asignacion (fase 4b). */
  vacaciones: boolean;
  /**
   * Mandar los adelantos aprobados al ERP como Employee Advance (fase 7b,
   * ADR-059). La cuenta es la que contabilidad pone en la compania del ERP.
   */
  adelantos: boolean;
  /** Mandar el control diario al ERP: cada dia con sus marcas (contrato E8, ADR-107). */
  diario: boolean;
  /**
   * Los ajustes de asistencia se configuran en el ERP (ADR-116): horarios, a quien le toca cada
   * uno, tolerancia, feriados, reglas de descuento y personal de confianza. La app los lee,
   * guarda una copia y sus pantallas de esos ajustes quedan de solo lectura.
   */
  ajustes: boolean;
  /**
   * Leer el canal de personas del ERP (ADR-131): foto, carnet, telefono y contactos con candado,
   * el catalogo de cargos desde el organigrama, los otros cargos y el visto bueno de sus vinculos.
   * Apagada de fabrica (2026-11-27): un deploy no la prende solo. Apagada, los datos vienen de
   * Employee como antes y los cargos se vuelven a editar en la app.
   */
  canal: boolean;
}

/** Hay direccion y clave del ERP en el servidor. */
export function erpConfigurado(): boolean {
  return !!(config.erp.url && config.erp.apiKey && config.erp.apiSecret);
}

export async function leerAjusteErp(prisma: PrismaService, empresaId: number): Promise<AjusteErp> {
  const fila = await prisma.client.ajuste.findUnique({
    where: { empresaId_clave: { empresaId, clave: CLAVE_AJUSTE_ERP } },
  });
  const v = (fila?.valor ?? {}) as Partial<AjusteErp>;
  return {
    activa: v.activa === true,
    compania: typeof v.compania === 'string' ? v.compania : null,
    automatico: v.automatico === true,
    marcas: v.marcas === true,
    asistencia: v.asistencia === true,
    permisos: v.permisos === true,
    vacaciones: v.vacaciones === true,
    adelantos: v.adelantos === true,
    // Retirado el 2026-11-17: el ERP lee el control diario de la app con su llave (ADR-122).
    diario: false,
    ajustes: v.ajustes === true,
    canal: v.canal === true,
  };
}

/** El canal de personas rige para esta empresa: integracion activa y la casilla del canal prendida. */
export async function canalPersonasActivo(prisma: PrismaService, empresaId: number): Promise<boolean> {
  if (!erpConfigurado()) return false;
  const a = await leerAjusteErp(prisma, empresaId);
  return a.activa && a.canal;
}

/** La integracion corre para esta empresa: el servidor tiene la clave y el admin la prendio. */
export async function erpActivo(prisma: PrismaService, empresaId: number): Promise<boolean> {
  return erpConfigurado() && (await leerAjusteErp(prisma, empresaId)).activa;
}

/**
 * Datos de la ficha que con la integracion viven SOLO en el ERP (ADR-055): la
 * app no los trae ni los guarda, borra las copias que tenia y no deja
 * cargarlos. Sin integracion (modo independiente) siguen en la ficha.
 */
export const CAMPOS_SOLO_EN_EL_ERP = [
  'ci',
  'genero',
  'estadoCivil',
  'emailPersonal',
  'direccion',
  'direccionMaps',
  'tipoContrato',
  'salarioBasico',
  'banco',
  'numeroCuenta',
  'titularCuenta',
] as const;
export type CampoSoloErp = (typeof CAMPOS_SOLO_EN_EL_ERP)[number];

export const ETIQUETAS_SOLO_ERP: Record<CampoSoloErp, string> = {
  ci: 'Carnet',
  genero: 'Genero',
  estadoCivil: 'Estado civil',
  emailPersonal: 'Correo personal',
  direccion: 'Direccion',
  direccionMaps: 'Ubicacion en el mapa',
  tipoContrato: 'Tipo de contrato',
  salarioBasico: 'Salario basico',
  banco: 'Banco',
  numeroCuenta: 'Numero de cuenta',
  titularCuenta: 'Titular de la cuenta',
};

/** Donde vive cada uno en el ERP (null: no tiene campo alla). "Aplicar" lo borra de la app solo si el ERP ya lo tiene. */
export const CAMPO_ERP_DE: Record<CampoSoloErp, string | null> = CAMPO_ERP_DE_SENSIBLE;
