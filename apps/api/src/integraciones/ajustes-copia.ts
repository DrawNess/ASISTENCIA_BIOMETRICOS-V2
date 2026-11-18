import { ConflictException } from '@nestjs/common';
import { indiceAjustesErp, type AjustesErp, type IndiceAjustesErp } from '@asistencia/domain';
import type { PrismaService } from '../prisma/prisma.service';
import { erpConfigurado, leerAjusteErp } from './ajuste-erp';

/**
 * La copia de los ajustes de asistencia del ERP (ADR-116), en la tabla `ajuste`.
 * La escribe ErpAjustesService al traerlos; la leen el motor de los reportes,
 * los descuentos y las pantallas. Son funciones sueltas (como ajuste-erp.ts)
 * para que los reportes no dependan del modulo de integraciones.
 */
export const CLAVE_COPIA_AJUSTES = 'integracion.erpnext.ajustes.copia';
export const CLAVE_ESTADO_AJUSTES = 'integracion.erpnext.ajustes.estado';
export const CLAVE_MOTOR = 'motor';

/**
 * Que tan nuevo es el lector de los ajustes del ERP. Sube cada vez que la app
 * aprende a leer algo que antes dejaba en `sinAplicar` (2: `anticipacionCorridos`,
 * 2026-11-18). Una copia leida con un lector anterior se pide entera otra vez,
 * aunque el ERP no haya cambiado de version: si no, lo nuevo seguiria sin aplicarse.
 */
export const LECTOR_AJUSTES = 2;

export interface CopiaAjustes {
  ajustes: AjustesErp;
  /** Cuando la app aplico esta version. */
  recibido: string;
  /** Con que lector se leyo (LECTOR_AJUSTES); ausente en las copias de antes. */
  lector?: number;
}

/** Como fue la ultima consulta al ERP. */
export interface EstadoAjustes {
  consultado: string;
  ok: boolean;
  /** La version que quedo aplicada (la de la copia). */
  version: string | null;
  error: string | null;
  /** El ERP ya sabe que se aplico (o que fallo). */
  acusado: boolean;
  /** Como quedo la copia de los documentos del ERP (ADR-117); ausente si el ERP no los manda. */
  documentos?: { publicados: number; archivados: number; pendientes: string[] };
}

/** Los ajustes se configuran en el ERP para esta empresa: hay clave, la integracion esta prendida y la casilla tambien. */
export async function ajustesDesdeErp(prisma: PrismaService, empresaId: number): Promise<boolean> {
  if (!erpConfigurado()) return false;
  const a = await leerAjusteErp(prisma, empresaId);
  return a.activa && a.ajustes;
}

export async function leerCopiaAjustes(prisma: PrismaService, empresaId: number): Promise<CopiaAjustes | null> {
  const fila = await prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_COPIA_AJUSTES } } });
  const v = fila?.valor as unknown as CopiaAjustes | undefined;
  return v?.ajustes?.version ? v : null;
}

/**
 * Con que se calcula: el indice de la copia si los ajustes vienen del ERP y ya
 * se trajeron alguna vez; null si no (la app usa sus tablas, como siempre).
 * Con la casilla prendida y el ERP caido se sigue calculando con la copia.
 */
export async function ajustesVigentes(prisma: PrismaService, empresaId: number): Promise<IndiceAjustesErp | null> {
  if (!(await ajustesDesdeErp(prisma, empresaId))) return null;
  const copia = await leerCopiaAjustes(prisma, empresaId);
  return copia ? indiceAjustesErp(copia.ajustes) : null;
}

/** Frena la edicion en la app de lo que se configura en el ERP (ADR-116). */
export async function exigirAjustesEnLaApp(prisma: PrismaService, empresaId: number, que: string): Promise<void> {
  if (await ajustesDesdeErp(prisma, empresaId)) {
    throw new ConflictException(`${que} se configuran en el ERP (Recursos Humanos → Horarios de asistencia): acá son de solo lectura`);
  }
}

/** Los juegos de reglas de las solicitudes que pueden venir del ERP (ADR-117). */
export type JuegoReglas = 'vacaciones' | 'finanzas' | 'horasExtra';

/** Donde se cambia cada juego en el ERP, como lo ve RR.HH. en su configuracion. */
const DONDE_REGLAS: Record<JuegoReglas, string> = {
  vacaciones: 'Configuración de Recursos Humanos → Vacaciones',
  finanzas: 'Configuración de Recursos Humanos → Anticipos y préstamos (reglas para pedirlos)',
  horasExtra: 'Configuración de Recursos Humanos → Horas extra (reglas para pedirlas)',
};

/**
 * Ese juego de reglas viene del ERP: los ajustes estan prendidos y la copia
 * trae al menos una version suya. Si el ERP todavia no las manda, siguen en la app.
 */
export async function reglasDesdeErp(prisma: PrismaService, empresaId: number, juego: JuegoReglas): Promise<boolean> {
  if (!(await ajustesDesdeErp(prisma, empresaId))) return false;
  const copia = await leerCopiaAjustes(prisma, empresaId);
  return (copia?.ajustes.reglasSolicitudes?.[juego]?.length ?? 0) > 0;
}

/** Frena la edicion en la app de un juego de reglas que se configura en el ERP (ADR-117). */
export async function exigirReglasEnLaApp(prisma: PrismaService, empresaId: number, juego: JuegoReglas, que: string): Promise<void> {
  if (await reglasDesdeErp(prisma, empresaId, juego)) {
    throw new ConflictException(`${que} se configuran en el ERP (${DONDE_REGLAS[juego]}): acá son de solo lectura`);
  }
}

/** La biblioteca de documentos viene del ERP: los ajustes estan prendidos y la copia trae la lista (aunque este vacia). */
export async function documentosDesdeErp(prisma: PrismaService, empresaId: number): Promise<boolean> {
  if (!(await ajustesDesdeErp(prisma, empresaId))) return false;
  const copia = await leerCopiaAjustes(prisma, empresaId);
  return Array.isArray(copia?.ajustes.documentos);
}

export async function exigirDocumentosEnLaApp(prisma: PrismaService, empresaId: number): Promise<void> {
  if (await documentosDesdeErp(prisma, empresaId)) {
    throw new ConflictException('Los documentos se publican desde el ERP (Configuración de Recursos Humanos → Documentos de la empresa): acá son de solo lectura');
  }
}

export interface AjusteMotor {
  /**
   * Desde este dia, sin entrada marcada la primera marca del dia cuenta como la
   * entrada (motor v3, ADR-115). null = apagado. Lo anterior a la fecha no cambia.
   */
  entradaTardiaDesde: string | null;
}

export async function leerAjusteMotor(prisma: PrismaService, empresaId: number): Promise<AjusteMotor> {
  const fila = await prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_MOTOR } } });
  const v = (fila?.valor ?? {}) as Partial<AjusteMotor>;
  return { entradaTardiaDesde: typeof v.entradaTardiaDesde === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.entradaTardiaDesde) ? v.entradaTardiaDesde : null };
}

export async function hoyDe(prisma: PrismaService, empresaId: number): Promise<string> {
  const empresa = await prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
  return new Intl.DateTimeFormat('en-CA', { timeZone: empresa?.timezone ?? 'America/La_Paz' }).format(new Date());
}

/**
 * Lo que rige segun el ERP, para mostrarlo en Configuracion en vez de las
 * pantallas de la app (que quedan de solo lectura). `activo: false` = esta
 * empresa configura sus ajustes en la app.
 */
export async function vistaAjustes(prisma: PrismaService, empresaId: number) {
  if (!(await ajustesDesdeErp(prisma, empresaId))) return { activo: false as const };
  const [copia, estadoFila, hoy] = await Promise.all([
    leerCopiaAjustes(prisma, empresaId),
    prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_ESTADO_AJUSTES } } }),
    hoyDe(prisma, empresaId),
  ]);
  const ultimaConsulta = (estadoFila?.valor as unknown as EstadoAjustes | undefined) ?? null;
  if (!copia) return { activo: true as const, version: null, recibido: null, ultimaConsulta, hoy, horarios: [], tolerancias: [], feriados: [], reglas: [], deConfianza: 0 };
  const a = copia.ajustes;
  const idx = indiceAjustesErp(a);
  const nombreUnidad = new Map(a.personas.filter((p) => p.unidad).map((p) => [p.unidad!, p.unidadNombre ?? p.unidad!]));
  // Quienes usan hoy cada horario, y por donde les llego (persona, cargo, unidad o empresa).
  const usoDe = new Map<string, { personas: number; unidades: Set<string>; origenes: Set<string> }>();
  for (const p of a.personas) {
    if (!p.activo) continue;
    const tramo = [...p.tramos].reverse().find((t) => t.desde <= hoy && (t.hasta === null || t.hasta >= hoy));
    if (!tramo) continue;
    const u = usoDe.get(tramo.horario) ?? { personas: 0, unidades: new Set<string>(), origenes: new Set<string>() };
    u.personas++;
    if (p.unidad) u.unidades.add(nombreUnidad.get(p.unidad) ?? p.unidad);
    if (tramo.origen) u.origenes.add(tramo.origen);
    usoDe.set(tramo.horario, u);
  }
  return {
    activo: true as const,
    version: a.version,
    recibido: copia.recibido,
    ultimaConsulta,
    hoy,
    horarios: a.horarios.map((h) => {
      const u = usoDe.get(h.id);
      return { id: h.id, nombre: h.nombre, dias: h.dias, personas: u?.personas ?? 0, unidades: [...(u?.unidades ?? [])].sort(), origenes: [...(u?.origenes ?? [])].sort() };
    }),
    tolerancias: a.tolerancias.map((t) => ({ ...t, vigente: idx.tolerancia(hoy) === t })),
    feriados: [...a.feriados]
      .sort((x, y) => x.fecha.localeCompare(y.fecha))
      .map((f) => ({ fecha: f.fecha, nombre: f.nombre, recargo: f.recargo, unidades: f.unidades.map((u) => nombreUnidad.get(u) ?? u) })),
    reglas: a.reglas.map((r) => ({ ...r, vigente: idx.reglas(hoy) === r })),
    deConfianza: a.personas.filter((p) => p.activo && idx.exento(p.empleado, hoy)).length,
  };
}

/** El horario de una persona segun el ERP, para su pestaña Horario. `activo: false` = lo decide la app. */
export async function vistaAjustesPersona(prisma: PrismaService, empresaId: number, empleadoId: number) {
  if (!(await ajustesDesdeErp(prisma, empresaId))) return { activo: false as const };
  const [copia, vinculo, hoy] = await Promise.all([
    leerCopiaAjustes(prisma, empresaId),
    prisma.client.erpVinculo.findFirst({ where: { empleadoId, empresaId }, select: { erpEmpleado: true } }),
    hoyDe(prisma, empresaId),
  ]);
  const idx = copia ? indiceAjustesErp(copia.ajustes) : null;
  const p = idx?.persona(vinculo?.erpEmpleado ?? null) ?? null;
  const nombreHorario = new Map(copia?.ajustes.horarios.map((h) => [h.id, h.nombre]) ?? []);
  return {
    activo: true as const,
    hoy,
    erpEmpleado: vinculo?.erpEmpleado ?? null,
    /** No esta en lo que mando el ERP: sigue con el horario de la app. */
    enElErp: p !== null,
    unidad: p?.unidadNombre ?? p?.unidad ?? null,
    tramos: (p?.tramos ?? []).map((t) => ({ ...t, horarioNombre: nombreHorario.get(t.horario) ?? t.horario })).reverse(),
    confianza: p?.exento ?? [],
    banco: (p?.banco ?? []).filter((b) => !b.anulado),
  };
}

/**
 * Los feriados de la empresa en un rango, para todo lo que no es el calculo del
 * dia de una persona (la agenda, el calendario de vacaciones colectivas, el
 * recargo de las horas extra, las listas que se mandan al ERP). Con los ajustes
 * en el ERP (ADR-116) son los suyos; si no, los de la tabla de la app.
 *
 * Un feriado de unas unidades nada mas (El Alto, por ejemplo) va con las
 * unidades en el nombre, o no va con `soloDeTodos`, que es lo que piden los
 * lugares donde el feriado vale para cualquiera.
 */
export async function feriadosDeLaEmpresa(
  prisma: PrismaService,
  empresaId: number,
  rango: { desde?: Date; hasta?: Date } = {},
  opciones: { soloDeTodos?: boolean } = {},
): Promise<Array<{ id: number | string; fecha: Date; nombre: string; recargo: number }>> {
  const copia = (await ajustesDesdeErp(prisma, empresaId)) ? await leerCopiaAjustes(prisma, empresaId) : null;
  if (!copia) {
    const filas = await prisma.client.feriado.findMany({
      where: { empresaId, ...(rango.desde || rango.hasta ? { fecha: { ...(rango.desde ? { gte: rango.desde } : {}), ...(rango.hasta ? { lte: rango.hasta } : {}) } } : {}) },
      orderBy: { fecha: 'asc' },
    });
    return filas.map((f) => ({ id: f.id, fecha: f.fecha, nombre: f.nombre, recargo: Number(f.recargo) }));
  }
  const nombreUnidad = new Map(copia.ajustes.personas.filter((p) => p.unidad).map((p) => [p.unidad!, p.unidadNombre ?? p.unidad!]));
  const desde = rango.desde?.toISOString().slice(0, 10) ?? '0000-00-00';
  const hasta = rango.hasta?.toISOString().slice(0, 10) ?? '9999-12-31';
  return copia.ajustes.feriados
    .filter((f) => f.fecha >= desde && f.fecha <= hasta && !(opciones.soloDeTodos && f.unidades.length > 0))
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((f) => ({
      id: `erp-${f.id}`,
      fecha: new Date(`${f.fecha}T00:00:00Z`),
      nombre: f.unidades.length ? `${f.nombre} (${f.unidades.map((u) => nombreUnidad.get(u) ?? u).join(', ')})` : f.nombre,
      recargo: f.recargo,
    }));
}
