import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import {
  VACACION_DIAS_COMPLETOS,
  diaCortoEsMedioDia,
  frenoCumpleanos,
  frenoMismoDia,
  minutosCubiertos,
  recorridoPermiso,
  siguientePaso,
  ventanaCumpleanosPara,
  ventanaCumpleanosVigente,
  ventanaDeHoras,
  type PersonaDoc,
} from '@asistencia/domain';
import type { EstadoPermiso, EtapaRechazo, Prisma, TipoPermiso } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { TIPOS_QUE_DESCUENTAN, VacacionesService } from '../vacaciones/vacaciones.service';
import { AreasService } from '../config/areas.service';
import { ReportesService } from '../reportes/reportes.service';
import { EMPLEADO_FOTO, FICHA_FOTO, fotoDeEmpleado } from '../fichas/foto-perfil';

/** Lo que lleva el aviso de un permiso (ver `datosDelAviso`, ADR-114). */
type DatosAviso = Record<string, string | number | boolean>;

/** Lo que hace falta de un permiso para armar su aviso. */
interface PermisoDelAviso {
  id: number;
  empresaId: number;
  empleadoId: number;
  tipo: string;
  fechaDesde: Date;
  fechaHasta: Date;
  medioDia: boolean;
  mitad: string | null;
  horaDesde: string | null;
  horaHasta: string | null;
  minutos: number | null;
  empleado: { nombre: string };
}

/** Filtros del historial. Todo opcional: sin filtros trae lo ultimo. */
/**
 * Correccion de RRHH: el trabajador muchas veces no sabe si su dia es con goce
 * o a cuenta de vacacion, y quien lo define es RRHH. Todo lo que llega aca
 * queda auditado con el valor anterior.
 */
export interface CorreccionInput {
  tipo?: TipoPermiso;
  fechaDesde?: string;
  fechaHasta?: string;
  medioDia?: boolean;
  /** Lo que dura (ADR-096): si llega uno de estos o `medioDia`, se reemplaza la duracion entera. */
  mitad?: Mitad | null;
  horaDesde?: string | null;
  horaHasta?: string | null;
  motivo?: string;
  /** Por que se corrige: obligatorio, es lo que se lee despues en la hoja. */
  razon: string;
}

/** Sobre que fecha se aplica el periodo del historial. */
export type EjeFecha = 'permiso' | 'solicitud' | 'aprobacion';

export interface HistorialFiltros {
  /** Que fecha mira el periodo: los dias del permiso, la solicitud o la firma. */
  eje?: EjeFecha;
  desde?: string;
  hasta?: string;
  estado?: EstadoPermiso;
  tipo?: TipoPermiso;
  empleadoId?: number;
  areaId?: number;
  /** Busca en el nombre del empleado y en el motivo. */
  q?: string;
}

/** Lo que RRHH puede elegir al calificar un permiso (ADR-063). */
export type Calificacion = 'permiso_goce' | 'permiso_sin_goce' | 'licencia_medica' | 'a_cuenta_vacacion' | 'compensacion' | 'otro';

export interface SolicitudInput {
  tipo: TipoPermiso;
  /** De que se trata el permiso, segun quien pide: orienta a RRHH (ADR-063). */
  pista?: 'salud' | 'tramite' | 'familiar' | 'personal';
  fechaDesde: string;
  fechaHasta: string;
  medioDia: boolean;
  /** Con medio dia, la manana o la tarde (ADR-096). */
  mitad?: Mitad;
  /** Permiso por horas (ADR-096): 'HH:MM', las dos juntas. */
  horaDesde?: string;
  horaHasta?: string;
  motivo: string;
  /** rrhh/admin pueden registrar por otro empleado (alta directa) */
  empleadoId?: number;
  /** Vacacion con menos anticipacion que la regla, como excepcion (2026-11-18). */
  excepcionAnticipacion?: boolean;
  /**
   * Alta directa de una vacacion (ADR-060): el documento que la autorizo
   * ('formulario' | 'cronica' | 'otro') y su numero o fecha.
   */
  documento?: 'formulario' | 'cronica' | 'otro';
  documentoDetalle?: string;
}

/** La mitad del dia de un medio dia (ADR-096). */
export type Mitad = 'manana' | 'tarde';

/** Lo que dura un permiso (ADR-096): dias, medio dia con su mitad, o unas horas. */
interface Duracion {
  medioDia: boolean;
  mitad: Mitad | null;
  horaDesde: string | null;
  horaHasta: string | null;
  /** Los minutos del horario que cubre un permiso por horas. */
  minutos: number | null;
}

/** Un permiso por horas es de hasta una jornada de la planilla: 8 horas (ADR-096). */
const MAX_MINUTOS_POR_HORAS = 8 * 60;

const INCLUIR = {
  empleado: {
    select: {
      id: true,
      nombre: true,
      pin: true,
      areaId: true,
      sucursal: { select: { codigo: true, nombre: true } },
      ...FICHA_FOTO,
    },
  },
  solicitadoPor: { select: { nombreCompleto: true, email: true, ...EMPLEADO_FOTO } },
  vistoBuenoPor: { select: { nombreCompleto: true, email: true, ...EMPLEADO_FOTO } },
  aprobadoJefePor: { select: { nombreCompleto: true, email: true, ...EMPLEADO_FOTO } },
  aprobadoRrhhPor: { select: { nombreCompleto: true, email: true, ...EMPLEADO_FOTO } },
  confirmadoPor: { select: { nombreCompleto: true, email: true, ...EMPLEADO_FOTO } },
  // La hoja firmada (ADR-100): cuando llego y de que tipo; los bytes van por /hoja-firmada.
  hojaFirmada: { select: { subido: true, mime: true, nombreArchivo: true, tamano: true, subidoPor: { select: { nombreCompleto: true, email: true } } } },
} satisfies Prisma.PermisoInclude;

/** La hoja firmada (ADR-100): una foto o un PDF. */
const MIMES_HOJA = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_HOJA_BYTES = 5 * 1024 * 1024;

/**
 * Flujo (ADR-010, ADR-099, ADR-100):
 * solicitado -> (jefe de area) aprobado_jefe -> (RRHH confirma) aprobado_jefe
 * con confirmadoEn -> (el solicitante envia la hoja firmada) -> (RRHH
 * registra) aprobado, con rechazo en cualquier etapa y cancelacion del
 * solicitante. Si el cargo lo pide, antes del jefe va el visto bueno de quien
 * coordina la sede (ADR-097): mientras no lo da, el permiso sigue
 * "solicitado" y el jefe no lo ve.
 */

/** Espera el visto bueno: hay quien lo de y todavia no lo dio (ADR-097). */
function esperaVistoBueno(p: { estado: EstadoPermiso; vistoBuenoUsuarioIds: number[]; vistoBuenoEn: Date | null }): boolean {
  return p.estado === 'solicitado' && p.vistoBuenoUsuarioIds.length > 0 && p.vistoBuenoEn === null;
}

/** Para las bandejas del jefe y de RRHH: sin visto bueno pendiente. */
const VISTO_BUENO_LISTO: Prisma.PermisoWhereInput = {
  OR: [{ vistoBuenoUsuarioIds: { isEmpty: true } }, { vistoBuenoEn: { not: null } }],
};

/** En que va el visto bueno: lo espera, ya se dio, se nego, o el cargo no lo lleva. */
export type EstadoVistoBueno = 'pendiente' | 'dado' | 'negado' | null;

function estadoVistoBueno(p: {
  estado: EstadoPermiso;
  etapaRechazo: EtapaRechazo | null;
  vistoBuenoUsuarioIds: number[];
  vistoBuenoEn: Date | null;
}): EstadoVistoBueno {
  // Negarlo tambien deja la hora (vistoBuenoEn): no es un visto bueno dado.
  if (p.estado === 'rechazado' && p.etapaRechazo === 'visto_bueno') return 'negado';
  if (p.vistoBuenoEn) return 'dado';
  return p.vistoBuenoUsuarioIds.length > 0 ? 'pendiente' : null;
}

/**
 * Nadie aprueba, da el visto bueno ni registra su propio permiso, aunque sea
 * RRHH (la matriz: "el solicitante no vota su propio permiso"; "RRHH no se
 * autorregistra").
 */
function noEsSuyo(u: UsuarioSesion, p: { empleadoId: number; solicitadoPorId: number }): void {
  if (esSuyo(u, p)) {
    throw new ForbiddenException('Tu propio permiso no lo puedes aprobar, dar el visto bueno, confirmar ni registrar: lo hace otra persona');
  }
}

/** Lo pidio el, o es de el (alguien lo pidio en su nombre). */
function esSuyo(u: UsuarioSesion, p: { empleadoId: number; solicitadoPorId: number }): boolean {
  return p.solicitadoPorId === u.id || (u.empleadoId !== null && u.empleadoId === p.empleadoId);
}

/** Sin jefe que lo apruebe y ya con el visto bueno si lo llevaba: lo confirma RRHH directo. */
/** Un grupo de aprobacion guardado en el permiso (ADR-131, fase 4). */
export interface GrupoGuardado {
  cargo: string | null;
  via: string;
  usuarioIds: number[];
  nombres: string;
  porId: number | null;
  en: string | null;
  /** Tiene la ultima palabra: decide y es el unico que rechaza; los demas dan su ok. */
  final: boolean;
  /** Lo que anoto el jefe con su ok (coordinar el reemplazo, etc.). */
  observacion: string | null;
  /** Da su conformidad despues de los jefes (2026-11-27): le llega al final, solo da su ok y no rechaza. */
  conformidad: boolean;
}

/** Los grupos de un permiso; vacio si es de un solo grupo (como siempre). */
export function gruposDe(valor: unknown): GrupoGuardado[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((x): GrupoGuardado[] => {
    const g = x as Partial<GrupoGuardado> | null;
    if (!g || !Array.isArray(g.usuarioIds)) return [];
    return [
      {
        cargo: typeof g.cargo === 'string' ? g.cargo : null,
        via: typeof g.via === 'string' ? g.via : '',
        usuarioIds: g.usuarioIds.filter((n): n is number => typeof n === 'number'),
        nombres: typeof g.nombres === 'string' ? g.nombres : '',
        porId: typeof g.porId === 'number' ? g.porId : null,
        en: typeof g.en === 'string' ? g.en : null,
        final: g.final === true,
        observacion: typeof g.observacion === 'string' ? g.observacion : null,
        conformidad: g.conformidad === true,
      },
    ];
  });
}

/**
 * Lo que falta de un permiso por grupos: primero los jefes; la conformidad (2026-11-27) recien
 * cuando todos los jefes aprobaron.
 */
export function gruposQueFaltan(grupos: GrupoGuardado[]): GrupoGuardado[] {
  const jefes = grupos.filter((g) => !g.conformidad && !g.porId);
  return jefes.length ? jefes : grupos.filter((g) => g.conformidad && !g.porId);
}

/** Ya aprobo lo suyo y espera a los otros grupos: no le queda nada por hacer. */
function yaAproboSuParte(p: { gruposAprobacion: unknown }, usuarioId: number): boolean {
  const mios = gruposDe(p.gruposAprobacion).filter((g) => g.usuarioIds.includes(usuarioId));
  return mios.length > 0 && mios.every((g) => g.porId !== null);
}

function sinJefeListo(p: { estado: EstadoPermiso; aprobadorUsuarioIds: number[]; vistoBuenoUsuarioIds: number[]; vistoBuenoEn: Date | null }): boolean {
  return p.estado === 'solicitado' && p.aprobadorUsuarioIds.length === 0 && !esperaVistoBueno(p);
}
/** La regla de los permisos de dias pasados (2026-12-02): hasta cuantos dias habiles atras. */
const CLAVE_PASADOS = 'permisos.pasados';
const DIAS_PASADOS_FABRICA = 5;

@Injectable()
export class PermisosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vacaciones: VacacionesService,
    private readonly areas: AreasService,
    private readonly reportes: ReportesService,
  ) {}

  // ---------- permisos de dias pasados (2026-12-02) ----------

  /** Hasta cuantos dias habiles atras se puede pedir quien tiene `permisos.pasados`; null = sin limite. */
  async reglaPasados(empresaId: number): Promise<{ dias: number | null }> {
    const fila = await this.prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_PASADOS } } });
    const v = (fila?.valor ?? null) as { dias?: number | null } | null;
    if (!v || !('dias' in v)) return { dias: DIAS_PASADOS_FABRICA };
    return { dias: v.dias === null ? null : Math.max(1, Math.min(60, Math.round(Number(v.dias) || DIAS_PASADOS_FABRICA))) };
  }

  async guardarReglaPasados(u: UsuarioSesion, dias: number | null) {
    const previa = await this.reglaPasados(u.empresaId);
    const valor = { dias };
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: CLAVE_PASADOS } },
      create: { empresaId: u.empresaId, clave: CLAVE_PASADOS, valor },
      update: { valor },
    });
    await this.prisma.client.auditoria.create({
      data: { empresaId: u.empresaId, usuarioId: u.id, accion: 'permisos.regla_pasados', entidad: 'ajuste', entidadId: CLAVE_PASADOS, antes: previa, despues: valor },
    });
    return this.reglaPasados(u.empresaId);
  }

  /**
   * Desde que dia puede pedir quien pregunta (para el calendario de la web y de la app):
   * sin `permisos.pasados`, desde hoy; con el, hasta los dias habiles atras de la regla
   * (los de su horario, sin feriados); sin limite, `desde` null. RR.HH. que registra por
   * otra persona no tiene limite y no pregunta aca.
   */
  async pasados(u: UsuarioSesion) {
    const [hoy, regla] = await Promise.all([this.vacaciones.hoy(u.empresaId), this.reglaPasados(u.empresaId)]);
    const puede = tiene(u, 'permisos.pasados');
    if (!puede) return { puede, dias: regla.dias, desde: hoy, hoy };
    if (regla.dias === null || !u.empleadoId) return { puede, dias: regla.dias, desde: regla.dias === null ? null : hoy, hoy };
    return { puede, dias: regla.dias, desde: await this.desdeHabilesAtras(u.empresaId, u.empleadoId, hoy, regla.dias), hoy };
  }

  /** El dia que queda `dias` dias habiles antes de hoy para esa persona (hoy no cuenta). */
  private async desdeHabilesAtras(empresaId: number, empleadoId: number, hoy: string, dias: number): Promise<string> {
    const atras = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
    const inicio = atras(hoy, dias * 3 + 14);
    const cfg = await this.vacaciones.config(empresaId);
    const libres = new Set(await this.reportes.noLaborables(empresaId, empleadoId, inicio, atras(hoy, 1), cfg.diasHabiles));
    let f = hoy;
    let cuenta = 0;
    while (cuenta < dias && f > inicio) {
      f = atras(f, 1);
      if (!libres.has(f)) cuenta++;
    }
    return f;
  }

  /** Quien pide para si un dia que ya paso necesita `permisos.pasados` y estar dentro de la regla. */
  private async exigirPasados(u: UsuarioSesion, fechaDesde: string): Promise<void> {
    const p = await this.pasados(u);
    if (fechaDesde >= p.hoy) return;
    if (!p.puede) throw new BadRequestException('No puedes pedir permisos de días que ya pasaron. Si lo necesitas, pide a RR.HH. que lo registre por ti.');
    if (p.desde && fechaDesde < p.desde) {
      throw new BadRequestException(`Puedes pedir días pasados hasta el ${p.desde.split('-').reverse().join('/')}. Para días anteriores, pide a RR.HH. que lo registre.`);
    }
  }

  async solicitar(u: UsuarioSesion, input: SolicitudInput) {
    const db = this.prisma.client;
    const esGestor = tiene(u, 'permisos.gestionar');
    const empleadoId = esGestor && input.empleadoId ? input.empleadoId : u.empleadoId;
    if (!empleadoId) {
      throw new BadRequestException(
        'Tu cuenta no esta vinculada a un empleado. Pide a RR.HH. que la vincule.',
      );
    }
    if (input.fechaDesde > input.fechaHasta) {
      throw new BadRequestException('El rango de fechas es invalido');
    }
    // El empleado tiene que ser de la misma empresa: un id de otra no se acepta.
    const deLaEmpresa = await db.empleado.findFirst({ where: { id: empleadoId, empresaId: u.empresaId }, select: { id: true } });
    if (!deLaEmpresa) throw new NotFoundException('Empleado no encontrado');

    // Con otro permiso esas fechas solo va la otra mitad del mismo dia (2026-11-20).
    const porOtra = esGestor && !!input.empleadoId && input.empleadoId !== u.empleadoId;
    await this.revisarMismoDia(u.empresaId, empleadoId, input.fechaDesde, input.fechaHasta, {
      medioDia: input.medioDia,
      mitad: input.mitad ?? null,
      horaDesde: input.horaDesde ?? null,
    }, !porOtra);

    // Vacacion o a cuenta de vacacion: el saldo decide si se puede enviar
    // (ADR-022). Los avisos no frenan, pero quedan en auditoria para que
    // quien aprueba los vea.
    // Alta directa de RRHH/admin para otro empleado: nace aprobado (caso V1).
    const altaDirecta = esGestor && !!input.empleadoId && input.empleadoId !== u.empleadoId;
    // Quien pide elige permiso o vacacion; el tipo del permiso lo pone RRHH al
    // aprobar (ADR-063). RRHH que registra por otro ya pone el tipo final.
    if (!altaDirecta && input.tipo !== 'permiso' && input.tipo !== 'vacacion' && input.tipo !== 'cumpleanos') {
      throw new BadRequestException('Pide un permiso o una vacación: si es con goce, sin goce o licencia médica lo decide RR.HH. al aprobar');
    }
    if (altaDirecta && input.tipo === 'permiso') {
      throw new BadRequestException('Al registrar por otra persona, elige el tipo: con goce, sin goce, licencia médica, a cuenta de vacación, compensación u otro');
    }
    // Dias que ya pasaron (2026-12-02): solo con `permisos.pasados` y dentro de la regla. RR.HH. que
    // registra por otra persona no tiene limite; el medio dia de cumpleanos tiene su propia ventana.
    if (!altaDirecta && input.tipo !== 'cumpleanos') await this.exigirPasados(u, input.fechaDesde);
    const duracion = await this.duracion(u.empresaId, empleadoId, input.tipo, input.fechaDesde, input.fechaHasta, input);
    if (input.tipo === 'cumpleanos') await this.exigirCumpleanos(u.empresaId, empleadoId, input.fechaDesde, !altaDirecta);
    let avisosVacacion: string[] = [];
    let excepcionAnticipacion = false;
    if (TIPOS_QUE_DESCUENTAN.includes(input.tipo)) {
      const previa = await this.vacaciones.previa(u, {
        empleadoId,
        tipo: input.tipo,
        desde: input.fechaDesde,
        hasta: input.fechaHasta,
        medioDia: duracion.medioDia,
        excepcion: input.excepcionAnticipacion === true,
      });
      // Pedida antes de la anticipacion de la regla: queda marcada para quien aprueba (2026-11-18).
      excepcionAnticipacion = previa.aplica && previa.avisos.some((a) => a.startsWith('Pedida como excepción'));
      if (previa.aplica) {
        // RRHH que registra una vacacion que ya paso (o ya autorizo en papel)
        // anota un hecho: el saldo no la frena, queda como aviso (ADR-060).
        // Sin dias habiles no hay nada que registrar.
        const frenos = altaDirecta ? previa.bloqueos.filter((b) => previa.dias === 0 && /habil/.test(b)) : previa.bloqueos;
        if (frenos.length > 0) throw new BadRequestException(frenos.join(' '));
        avisosVacacion = [
          ...(altaDirecta ? previa.bloqueos : []),
          ...previa.avisos,
          ...previa.solapamientos.map((s: string) => `Coincide con ${s}`),
        ];
      }
    }

    // Si no es alta directa, se decide ahora a que area le toca aprobar la etapa 1 (ADR-023):
    // la propia, o la de arriba si el que pide es el jefe o el area no tiene.
    // Sin nadie en la cadena no hay etapa 1: va directo a RRHH.
    const estado: EstadoPermiso = altaDirecta ? 'aprobado' : 'solicitado';
    // Quien aprueba la etapa 1 sale de la cadena de mando del organigrama (ADR-024):
    // quien ocupa el cargo de arriba (con usuario), si no el jefe del area, si no el de arriba.
    const aprobador =
      estado === 'solicitado' ? await this.areas.aprobadorDe(u.empresaId, empleadoId, u.id) : null;
    // Antes del jefe, el visto bueno de quien coordina su sede, si su cargo lo pide (ADR-097).
    const vistoBueno =
      estado === 'solicitado' ? await this.areas.vistoBuenoDe(u.empresaId, empleadoId, u.id) : null;
    // Con varios cargos, aprueban los jefes de todos (ADR-131, fase 4): un grupo por jefatura.
    const grupos = estado === 'solicitado' ? await this.areas.gruposDeAprobacion(u.empresaId, empleadoId, u.id) : [];
    const variosGrupos = grupos.length > 1;
    // La conformidad (2026-11-27) llega despues: al principio aprueban solo los jefes.
    const jefes = grupos.filter((g) => !g.conformidad);

    const permiso = await db.permiso.create({
      data: {
        empresaId: u.empresaId,
        empleadoId,
        tipo: input.tipo,
        fechaDesde: fecha(input.fechaDesde),
        fechaHasta: fecha(input.fechaHasta),
        ...duracion,
        motivo: input.motivo,
        pista: input.tipo === 'permiso' ? (input.pista ?? null) : null,
        tipoPedido: input.tipo,
        estado,
        excepcionAnticipacion,
        solicitadoPorId: u.id,
        aprobadorAreaId: aprobador?.areaId ?? null,
        aprobadorUsuarioIds: variosGrupos ? [...new Set(jefes.flatMap((g) => g.usuarioIds))] : (aprobador?.usuarioIds ?? []),
        aprobadorVia: variosGrupos ? jefes.map((g) => g.via).join(' · ') : (aprobador?.etiqueta ?? null),
        gruposAprobacion: variosGrupos
          ? grupos.map((g) => ({
              cargo: g.cargo,
              via: g.via,
              usuarioIds: g.usuarioIds,
              nombres: g.nombres,
              final: g.final,
              conformidad: g.conformidad,
              porId: null,
              en: null,
              observacion: null,
            }))
          : [],
        vistoBuenoUsuarioIds: vistoBueno?.usuarioIds ?? [],
        vistoBuenoVia: vistoBueno?.usuarioIds.length ? vistoBueno.etiqueta : null,
        ...(estado === 'aprobado' ? { aprobadoRrhhPorId: u.id, aprobadoRrhhEn: new Date() } : {}),
        // El documento solo lo anota RRHH al registrar (alta directa).
        ...(altaDirecta && input.documento
          ? { documento: input.documento, documentoDetalle: input.documentoDetalle?.trim() || null }
          : {}),
      },
      include: INCLUIR,
    });

    await this.auditar(u, permiso.id, `permiso.crear_${estado}`, {
      motivo: input.motivo,
      ...(permiso.documento ? { documento: permiso.documento, documentoDetalle: permiso.documentoDetalle } : {}),
      ...(avisosVacacion.length > 0 ? { avisosVacacion } : {}),
      ...(vistoBueno ? { vistoBueno: { via: vistoBueno.etiqueta, usuarioIds: vistoBueno.usuarioIds } } : {}),
    });
    if (estado === 'solicitado') {
      // Cada aviso dice cuando falta: los dias, medio dia o las horas (ADR-114).
      const datos = await this.datosDelAviso(permiso);
      // RRHH se entera desde que alguien pide (ADR-099): lo ve en curso y lo
      // registra cuando el flujo termina. Si va directo a RRHH, le llega como
      // "por registrar" (notificarJefes sin jefes).
      if (esperaVistoBueno(permiso) || permiso.aprobadorUsuarioIds.length > 0) {
        await this.notificarRrhh(u.empresaId, datos, 'permiso_en_curso');
      }
      if (esperaVistoBueno(permiso)) {
        await this.avisar(permiso.vistoBuenoUsuarioIds, u.empresaId, 'permiso_visto_bueno', datos);
      } else {
        await this.notificarJefes(permiso.aprobadorUsuarioIds, u.empresaId, datos);
        // El cargo pide visto bueno pero en su sede no hay nadie que lo de: se
        // avisa a quien esta arriba de ese cargo (el Jefe de Operaciones), salvo
        // que ya le haya llegado como jefe (un solo aviso por persona).
        const copia = (vistoBueno?.copiaUsuarioIds ?? []).filter((id) => !permiso.aprobadorUsuarioIds.includes(id));
        if (vistoBueno && copia.length > 0) {
          await this.avisar(copia, u.empresaId, 'permiso_sin_visto_bueno', { ...datos, via: vistoBueno.etiqueta });
        }
      }
    }
    return permiso;
  }

  async mios(u: UsuarioSesion) {
    if (!u.empleadoId) return [];
    const lista = await this.conHabiles(
      u.empresaId,
      this.conEtapa(
        await this.prisma.client.permiso.findMany({
          where: { empresaId: u.empresaId, empleadoId: u.empleadoId },
          include: INCLUIR,
          orderBy: { id: 'desc' },
          take: 50,
        }),
      ),
    );
    // Lo que sigue en cada una, con nombres (ADR-109): quienes quedaron anotados y RR.HH., en una sola consulta.
    const ids = [...new Set(lista.flatMap((p) => [...p.aprobadorUsuarioIds, ...p.vistoBuenoUsuarioIds]))];
    const [personas, rrhh, zona] = await Promise.all([
      ids.length
        ? this.prisma.client.usuario.findMany({ where: { id: { in: ids } }, select: { id: true, nombreCompleto: true, email: true }, orderBy: { id: 'asc' } })
        : [],
      this.prisma.client.usuario.findMany({
        where: { empresaId: u.empresaId, rol: await this.rolDeRrhh(u.empresaId), activo: true },
        select: { nombreCompleto: true, email: true },
        orderBy: { id: 'asc' },
      }),
      this.zona(u.empresaId),
    ]);
    const porId = new Map(personas.map((x) => [x.id, x]));
    const de = (lista: number[]): PersonaDoc[] => lista.map((id) => porId.get(id)).filter((x): x is NonNullable<typeof x> => !!x);
    return lista.map((p) => {
      // Con varios cargos (ADR-131, fase 4), lo que sigue son los jefes que faltan.
      const faltan = gruposQueFaltan(gruposDe(p.gruposAprobacion));
      const variosGrupos = gruposDe(p.gruposAprobacion).length > 1;
      return {
      ...p,
      siguiente: siguientePaso(
        {
          ...p,
          cadena: {
            area: null,
            jefes: de(variosGrupos ? [...new Set(faltan.flatMap((g) => g.usuarioIds))] : p.aprobadorUsuarioIds),
            etapa: variosGrupos ? faltan.map((g) => g.via).join(' y ') : p.aprobadorVia,
            rrhh,
            vistoBueno: p.vistoBuenoUsuarioIds.length ? { etapa: p.vistoBuenoVia, personas: de(p.vistoBuenoUsuarioIds) } : null,
          },
        },
        zona,
      ),
      };
    });
  }

  /** La zona horaria de la empresa, para las fechas que se dicen en palabras. */
  private async zona(empresaId: number): Promise<string> {
    const e = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    return e?.timezone ?? 'America/La_Paz';
  }

  /**
   * A cada solicitud le suma sus dias habiles: los que la persona debia
   * trabajar segun su horario, sin feriados (ADR-060 para las vacaciones y,
   * desde ADR-085, tambien los permisos). Asi la lista dice "5 dias habiles"
   * y un martes a martes no cuenta el domingo.
   */
  private async conHabiles<
    T extends { empleadoId: number; tipo: TipoPermiso; fechaDesde: Date; fechaHasta: Date; medioDia: boolean; horaDesde: string | null },
  >(empresaId: number, lista: T[]): Promise<Array<T & { diasHabiles: number | null }>> {
    const h = await this.vacaciones.habilesDe(empresaId, lista);
    // Un permiso por horas no suma dias: se cuenta en horas (`minutos`, ADR-096).
    return lista.map((p, i) => ({ ...p, diasHabiles: p.horaDesde ? 0 : (h[i] ?? 0) }));
  }

  /**
   * El horario de un dia de una persona y, con `desde` y `hasta`, los minutos
   * de ese horario que cubre un permiso por horas (ADR-096). RRHH pregunta por
   * cualquiera; los demas, solo por si mismos.
   */
  async horasDelDia(u: UsuarioSesion, input: { fecha: string; desde?: string; hasta?: string; empleadoId?: number }) {
    const empleadoId = tiene(u, 'permisos.gestionar') && input.empleadoId ? input.empleadoId : u.empleadoId;
    if (!empleadoId) throw new BadRequestException('Tu cuenta no esta vinculada a un empleado');
    const h = await this.reportes.horarioDelDia(u.empresaId, empleadoId, input.fecha);
    const total = minutosCubiertos(h.bloques, { desdeMin: 0, hastaMin: 3 * 1440 });
    const minutos =
      input.desde && input.hasta && input.desde < input.hasta && h.bloques.length
        ? minutosCubiertos(h.bloques, ventanaDeHoras(h.bloques, input.desde, input.hasta))
        : null;
    return { fecha: input.fecha, turno: h.turno, feriado: h.feriado, bloques: h.bloques, total, minutos };
  }

  /**
   * El medio dia de cumpleanos de una persona (ADR-128): la ventana abierta hoy
   * o la proxima, y si ya lo pidio. La web y la app lo muestran en la Nueva
   * solicitud solo con la ventana abierta.
   */
  async cumpleanos(u: UsuarioSesion, empleadoIdPedido?: number) {
    const empleadoId = tiene(u, 'permisos.gestionar') && empleadoIdPedido ? empleadoIdPedido : u.empleadoId;
    if (!empleadoId) return { conFecha: false, abierta: false, cumple: null, desde: null, hasta: null, pedido: null };
    const [nacimiento, hoy] = await Promise.all([this.nacimiento(u.empresaId, empleadoId), this.vacaciones.hoy(u.empresaId)]);
    if (!nacimiento) return { conFecha: false, abierta: false, cumple: null, desde: null, hasta: null, pedido: null };
    const v = ventanaCumpleanosVigente(nacimiento, hoy);
    const abierta = hoy >= v.desde && hoy <= v.hasta;
    const pedido = abierta ? await this.cumpleanosPedido(u.empresaId, empleadoId, v.desde, v.hasta) : null;
    return { conFecha: true, abierta, cumple: v.cumple, desde: v.desde, hasta: v.hasta, pedido };
  }

  private async nacimiento(empresaId: number, empleadoId: number): Promise<string | null> {
    const e = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId },
      select: { ficha: { select: { fechaNacimiento: true } } },
    });
    return e?.ficha?.fechaNacimiento ? iso(e.ficha.fechaNacimiento) : null;
  }

  /** El de cumpleanos que ya pidio dentro de una ventana (sin rechazados ni cancelados). */
  private async cumpleanosPedido(empresaId: number, empleadoId: number, desde: string, hasta: string, excluirId?: number) {
    const p = await this.prisma.client.permiso.findFirst({
      where: {
        empresaId,
        empleadoId,
        tipo: 'cumpleanos',
        estado: { in: ['solicitado', 'aprobado_jefe', 'aprobado'] },
        fechaDesde: { gte: fecha(desde), lte: fecha(hasta) },
        ...(excluirId ? { id: { not: excluirId } } : {}),
      },
      select: { id: true, fechaDesde: true, estado: true, mitad: true },
      orderBy: { fechaDesde: 'asc' },
    });
    return p ? { id: p.id, fecha: iso(p.fechaDesde), estado: p.estado, mitad: p.mitad } : null;
  }

  /** Frena el de cumpleanos fuera de su ventana o si ya se pidio el de ese cumpleanos (ADR-128). */
  private async exigirCumpleanos(empresaId: number, empleadoId: number, dia: string, persona: boolean, excluirId?: number): Promise<void> {
    const [nacimiento, hoy] = await Promise.all([this.nacimiento(empresaId, empleadoId), this.vacaciones.hoy(empresaId)]);
    const ventana = nacimiento ? ventanaCumpleanosPara(nacimiento, dia) : null;
    const otro = ventana ? await this.cumpleanosPedido(empresaId, empleadoId, ventana.desde, ventana.hasta, excluirId) : null;
    const freno = frenoCumpleanos({ nacimiento, fecha: dia, hoy, persona, yaPedido: otro?.fecha ?? null });
    if (!freno) {
      // Va en un dia que se trabaja: la web y el celular no dejan elegir los otros, pero la API tambien lo cuida.
      const h = await this.reportes.horarioDelDia(empresaId, empleadoId, dia);
      if (h.bloques.length) return;
      const quien = persona ? 'trabajas' : 'trabaja';
      throw new BadRequestException(
        h.feriado
          ? `Ese día es feriado (${h.feriado}): el medio día de cumpleaños va en un día que ${quien}.`
          : `Ese día no se trabaja según el horario: el medio día de cumpleaños va en un día que ${quien}.`,
      );
    }
    // RR.HH. que lo registra por otra persona lee "su", no "tu".
    throw new BadRequestException(persona ? freno : freno.replace(/^Tu /, 'Su ').replace('Falta tu', 'Falta su').replace('Ya pediste', 'Ya tiene pedido'));
  }

  /**
   * Otro permiso vigente o en tramite en esas fechas: solo se acepta la otra
   * mitad del mismo dia (la manana de una cosa y la tarde de otra, 2026-11-20),
   * y no en un dia corto como el sabado, que ya es medio dia (ADR-129).
   */
  private async revisarMismoDia(
    empresaId: number,
    empleadoId: number,
    desde: string,
    hasta: string,
    nuevo: { medioDia: boolean; mitad: string | null; horaDesde: string | null },
    persona: boolean,
    excluirId?: number,
  ): Promise<void> {
    const otros = await this.prisma.client.permiso.findMany({
      where: {
        empresaId,
        empleadoId,
        ...(excluirId ? { id: { not: excluirId } } : {}),
        estado: { in: ['solicitado', 'aprobado_jefe', 'aprobado'] },
        fechaDesde: { lte: fecha(hasta) },
        fechaHasta: { gte: fecha(desde) },
      },
      select: { fechaDesde: true, fechaHasta: true, medioDia: true, mitad: true, horaDesde: true },
    });
    if (!otros.length) return;
    const diaCorto = desde === hasta && nuevo.medioDia ? diaCortoEsMedioDia((await this.reportes.horarioDelDia(empresaId, empleadoId, desde)).bloques) : false;
    const freno = frenoMismoDia({
      nuevo: { fechaDesde: desde, fechaHasta: hasta, ...nuevo },
      otros: otros.map((o) => ({ fechaDesde: iso(o.fechaDesde), fechaHasta: iso(o.fechaHasta), medioDia: o.medioDia, mitad: o.mitad, horaDesde: o.horaDesde })),
      diaCorto,
      persona,
    });
    if (freno) throw new BadRequestException(freno);
  }

  /**
   * Revisa y completa lo que dura un permiso (ADR-096). El medio dia guarda
   * su mitad; las versiones viejas de la app no la mandan y queda null, que
   * cubre el dia entero como antes. Unas horas: un solo dia, nunca vacacion,
   * dentro del horario de ese dia y sin taparlo entero; se guardan los minutos
   * del horario que cubren, sin el almuerzo. Las vacaciones van por dias
   * completos (2026-11-18); `historico` deja corregir otra cosa de una vacacion
   * de medio dia que ya estaba aprobada.
   */
  private async duracion(
    empresaId: number,
    empleadoId: number,
    tipo: TipoPermiso,
    desde: string,
    hasta: string,
    d: { medioDia: boolean; mitad?: Mitad | null; horaDesde?: string | null; horaHasta?: string | null },
    historico = false,
  ): Promise<Duracion> {
    const vacacion = tipo === 'vacacion' || tipo === 'a_cuenta_vacacion';
    if (vacacion && d.medioDia && !historico) throw new BadRequestException(VACACION_DIAS_COMPLETOS);
    // El de cumpleanos (ADR-128) es siempre medio dia, con su manana o su tarde.
    if (tipo === 'cumpleanos' && !historico && (!d.medioDia || !d.mitad || desde !== hasta || d.horaDesde)) {
      throw new BadRequestException('El medio día de cumpleaños es medio día: elige la mañana o la tarde de un solo día.');
    }
    if (!d.horaDesde || !d.horaHasta) {
      const medio = d.medioDia && desde === hasta;
      return { medioDia: d.medioDia, mitad: medio ? (d.mitad ?? null) : null, horaDesde: null, horaHasta: null, minutos: null };
    }
    if (d.medioDia) throw new BadRequestException('Elige medio día o unas horas, no las dos');
    if (desde !== hasta) throw new BadRequestException('Un permiso por horas es de un solo día');
    if (vacacion) throw new BadRequestException(VACACION_DIAS_COMPLETOS);
    if (d.horaDesde >= d.horaHasta) throw new BadRequestException('La hora de vuelta tiene que ser después de la hora de salida');
    const h = await this.reportes.horarioDelDia(empresaId, empleadoId, desde);
    if (!h.bloques.length) {
      throw new BadRequestException(h.feriado ? `Ese día es feriado (${h.feriado}): no hace falta permiso` : 'Ese día no se trabaja según el horario: no hace falta permiso');
    }
    const horario = h.bloques.map((b) => `${b.inicio} a ${b.fin}`).join(' y ');
    const minutos = minutosCubiertos(h.bloques, ventanaDeHoras(h.bloques, d.horaDesde, d.horaHasta));
    if (minutos === 0) throw new BadRequestException(`Esas horas quedan fuera del horario de ese día (${horario})`);
    if (minutos >= minutosCubiertos(h.bloques, { desdeMin: 0, hastaMin: 3 * 1440 })) {
      throw new BadRequestException(`Esas horas cubren todo el horario de ese día (${horario}): pide el día entero`);
    }
    if (minutos > MAX_MINUTOS_POR_HORAS) {
      throw new BadRequestException('Un permiso por horas es de hasta 8 horas: para más, pide medio día o el día entero');
    }
    return { medioDia: false, mitad: null, horaDesde: d.horaDesde, horaHasta: d.horaHasta, minutos };
  }

  /**
   * Antes de enviar una solicitud (ADR-085): cuantos dias habiles tiene el
   * rango para esa persona y que dias del rango no se trabajan (domingos,
   * los libres de su horario y feriados), para pintarlos en el calendario.
   * RRHH puede preguntar por otra persona; los demas, solo por si mismos.
   */
  async diasHabiles(u: UsuarioSesion, input: { desde: string; hasta: string; empleadoId?: number }) {
    const empleadoId = tiene(u, 'permisos.gestionar') && input.empleadoId ? input.empleadoId : u.empleadoId;
    if (!empleadoId) throw new BadRequestException('Tu cuenta no esta vinculada a un empleado');
    if (input.desde > input.hasta) throw new BadRequestException('El rango de fechas es invalido');
    const cfg = await this.vacaciones.config(u.empresaId);
    const noLaborables = await this.reportes.noLaborables(u.empresaId, empleadoId, input.desde, input.hasta, cfg.diasHabiles);
    const corridos = Math.round((Date.parse(input.hasta) - Date.parse(input.desde)) / 86_400_000) + 1;
    return { diasHabiles: corridos - noLaborables.length, noLaborables };
  }

  /**
   * Anota si el area del empleado tiene jefe, para que la lista pueda dibujar
   * el camino real: sin jefe la etapa 1 no existe y la solicitud arranca
   * directamente en RRHH.
   */
  private conEtapa<
    T extends {
      estado: EstadoPermiso;
      etapaRechazo: EtapaRechazo | null;
      aprobadorUsuarioIds: number[];
      vistoBuenoUsuarioIds: number[];
      vistoBuenoEn: Date | null;
    },
  >(lista: T[]): Array<T & { tieneJefe: boolean; vistoBueno: EstadoVistoBueno }> {
    // Quien aprueba quedo escrito al crear (ADR-024), y quien da el visto bueno (ADR-097).
    return lista.map((p) => ({
      ...p,
      tieneJefe: p.aprobadorUsuarioIds.length > 0,
      vistoBueno: estadoVistoBueno(p),
    }));
  }

  /** Bandeja segun rol: jefe = solicitados de sus areas; rrhh/admin = etapa final. */
  async bandeja(u: UsuarioSesion) {
    return this.conHabiles(u.empresaId, await this.bandejaSinHabiles(u));
  }

  private async bandejaSinHabiles(u: UsuarioSesion) {
    const db = this.prisma.client;
    // El visto bueno que me toca dar (ADR-097): lo ve quien coordina la sede, sea o no jefe.
    const miVistoBueno: Prisma.PermisoWhereInput = {
      estado: 'solicitado',
      vistoBuenoUsuarioIds: { has: u.id },
      vistoBuenoEn: null,
    };
    // Confirmar y registrar van solo a la bandeja de RRHH, como sus avisos
    // (rolDeRrhh): los admin no los cargan en la suya ni en el contador; los
    // ven en el historial y actuan desde el permiso (decision del usuario, 2026-11-02).
    if (!tiene(u, 'permisos.gestionar') || u.rol !== (await this.rolDeRrhh(u.empresaId))) {
      // Lo que le toca a el: permisos donde quedo anotado como aprobador de la
      // etapa 1, ya con el visto bueno si hacia falta, y los visto bueno suyos.
      return this.conEtapa(
        await db.permiso.findMany({
          where: {
            empresaId: u.empresaId,
            OR: [{ AND: [{ estado: 'solicitado', aprobadorUsuarioIds: { has: u.id } }, VISTO_BUENO_LISTO] }, miVistoBueno],
          },
          include: INCLUIR,
          orderBy: { id: 'asc' },
        }).then((l) => l.filter((p) => !yaAproboSuParte(p, u.id))),
      );
    }
    {
      // Por confirmar y por registrar: el flujo ya termino (lo aprobo el jefe,
      // o no tenia jefe y ya tiene el visto bueno); lo confirmado espera la
      // hoja firmada (ADR-100). Y si ademas es jefe de alguien por el
      // organigrama, lo que le toca como jefe. Lo que sigue en curso lo ve en
      // "En curso" (enCurso), sin poder resolverlo (ADR-099). Lo suyo no: no
      // lo puede confirmar ni registrar (noEsSuyo) y le sumaba en el contador.
      return this.conEtapa(
        await db.permiso.findMany({
          where: {
            empresaId: u.empresaId,
            NOT: [{ solicitadoPorId: u.id }, ...(u.empleadoId ? [{ empleadoId: u.empleadoId }] : [])],
            OR: [
              { estado: 'aprobado_jefe' },
              { AND: [{ estado: 'solicitado', aprobadorUsuarioIds: { isEmpty: true } }, VISTO_BUENO_LISTO] },
              { AND: [{ estado: 'solicitado', aprobadorUsuarioIds: { has: u.id } }, VISTO_BUENO_LISTO] },
              miVistoBueno,
            ],
          },
          include: INCLUIR,
          orderBy: { id: 'asc' },
        }).then((l) => l.filter((p) => p.estado !== 'solicitado' || !yaAproboSuParte(p, u.id))),
      );
    }
    return [];
  }

  /**
   * Para RRHH: las solicitudes que siguen en curso (esperando el visto bueno o
   * al jefe). Las ve desde que se piden para saber que viene; no las resuelve:
   * las registra cuando el flujo termina (ADR-099).
   */
  async enCurso(u: UsuarioSesion) {
    // Como la bandeja: es de RRHH, no de los admin (2026-11-02).
    if (!tiene(u, 'permisos.gestionar') || u.rol !== (await this.rolDeRrhh(u.empresaId))) return [];
    const lista = await this.prisma.client.permiso.findMany({
      where: {
        empresaId: u.empresaId,
        estado: 'solicitado',
        OR: [{ NOT: { aprobadorUsuarioIds: { isEmpty: true } } }, { vistoBuenoEn: null, NOT: { vistoBuenoUsuarioIds: { isEmpty: true } } }],
      },
      include: INCLUIR,
      orderBy: { id: 'asc' },
    });
    return this.conHabiles(u.empresaId, this.conEtapa(lista));
  }

  async aprobar(u: UsuarioSesion, id: number, calificacion?: Calificacion, observacion?: string) {
    const permiso = await this.obtenerParaResolver(u, id);
    if (esperaVistoBueno(permiso)) {
      throw new BadRequestException(`Falta el visto bueno (${permiso.vistoBuenoVia ?? 'de quien coordina la sede'}): sin él no avanza`);
    }
    void calificacion; // la calificacion la pone RRHH al registrar (ADR-099)
    if (permiso.estado === 'solicitado') {
      // Sin nadie que apruebe arriba no hay etapa del jefe: RRHH lo aprueba y
      // registra de una vez, con la hoja firmada.
      if (permiso.aprobadorUsuarioIds.length === 0) {
        throw new BadRequestException('No tiene jefe que lo apruebe: lo confirma RR.HH. (Confirmar)');
      }
      await this.autorizarEtapaJefe(u, permiso);
      // Con varios cargos aprueban todos los grupos (ADR-131, fase 4). Quien esta
      // en un grupo aprueba su parte; alguien mas arriba en la cadena, lo que falta.
      const grupos = gruposDe(permiso.gruposAprobacion);
      let gruposDespues: GrupoGuardado[] | null = null;
      if (grupos.length > 1) {
        // Primero los jefes; la conformidad (2026-11-27) recien cuando ellos aprobaron.
        const turno = gruposQueFaltan(grupos);
        const mios = turno.filter((g) => g.usuarioIds.includes(u.id));
        if (!mios.length && grupos.some((g) => g.porId && g.usuarioIds.includes(u.id))) {
          throw new BadRequestException(`Ya aprobaste tu parte: falta ${turno.map((g) => g.via).join(' y ')}`);
        }
        if (!mios.length && grupos.some((g) => g.conformidad && !g.porId && g.usuarioIds.includes(u.id))) {
          throw new BadRequestException(`Tu conformidad va después: primero aprueba ${turno.map((g) => g.via).join(' y ')}`);
        }
        // La conformidad la da quien la tiene: alguien mas arriba en la cadena no la reemplaza.
        if (!mios.length && turno.some((g) => g.conformidad)) {
          throw new ForbiddenException(`Falta la conformidad de ${turno.map((g) => g.nombres || g.via).join(' y ')}`);
        }
        const ahora = new Date().toISOString();
        gruposDespues = grupos.map((g) =>
          turno.includes(g) && (mios.length ? mios.includes(g) : true) ? { ...g, porId: u.id, en: ahora, observacion: observacion?.trim() || null } : g,
        );
        const faltan = gruposQueFaltan(gruposDespues);
        if (faltan.length) {
          // Aprobaron todos los jefes y falta la conformidad: ahora le toca a quien la da.
          const llegaConformidad = faltan.every((g) => g.conformidad) && !turno.some((g) => g.conformidad);
          const conformidad = llegaConformidad ? [...new Set(faltan.flatMap((g) => g.usuarioIds))] : null;
          const parte = await this.prisma.client.permiso.updateMany({
            where: { id, estado: 'solicitado', gruposAprobacion: { equals: permiso.gruposAprobacion as Prisma.InputJsonValue } },
            data: {
              gruposAprobacion: gruposDespues as unknown as Prisma.InputJsonValue,
              ...(conformidad ? { aprobadorUsuarioIds: conformidad, aprobadorVia: faltan.map((g) => g.via).join(' · ') } : {}),
            },
          });
          if (parte.count === 0) throw new BadRequestException('La solicitud cambió mientras la aprobabas: vuelve a abrirla');
          await this.auditar(u, id, 'permiso.aprobar_parte', conformidad ? { pasaAConformidad: conformidad } : undefined);
          await this.notificarSolicitante(permiso.solicitadoPorId, id, 'permiso_avanza', permiso.tipo);
          if (conformidad) await this.notificarJefes(conformidad, u.empresaId, await this.datosDelAviso(permiso));
          return this.prisma.client.permiso.findUniqueOrThrow({ where: { id }, include: INCLUIR });
        }
      }
      // El jefe aprueba y desde ahi vale en la asistencia (ADR-099). Solo si
      // sigue esperando: dos aprobaciones a la vez no avisan dos veces.
      const hecho = await this.prisma.client.permiso.updateMany({
        where: { id, estado: 'solicitado' },
        data: {
          estado: 'aprobado_jefe',
          // Con conformidad (2026-11-27) el jefe es quien aprobo antes; la conformidad queda en su grupo.
          aprobadoJefePorId: gruposDespues?.filter((g) => !g.conformidad && g.porId).at(-1)?.porId ?? u.id,
          aprobadoJefeEn: new Date(),
          ...(gruposDespues ? { gruposAprobacion: gruposDespues as unknown as Prisma.InputJsonValue } : {}),
        },
      });
      if (hecho.count === 0) throw new BadRequestException('Esta solicitud ya fue resuelta');
      const r = await this.prisma.client.permiso.findUniqueOrThrow({ where: { id }, include: INCLUIR });
      await this.auditar(u, id, 'permiso.aprobar_jefe');
      await this.notificarSolicitante(permiso.solicitadoPorId, id, 'permiso_aprobado', permiso.tipo);
      const rrhh = await this.notificarRrhh(u.empresaId, await this.datosDelAviso(permiso));
      await this.avisarAprobado(permiso, [u.id, permiso.solicitadoPorId, ...rrhh]);
      return r;
    }
    if (permiso.estado === 'aprobado_jefe') {
      throw new BadRequestException(
        permiso.confirmadoEn
          ? 'Ya está aprobado y confirmado: falta la hoja firmada y que RR.HH. lo registre'
          : 'Ya está aprobado y vale: falta que RR.HH. lo confirme',
      );
    }
    throw new BadRequestException(`El permiso esta en estado ${permiso.estado}`);
  }

  /**
   * RRHH confirma lo que aprobo el jefe (ADR-100), y lo califica si el
   * permiso no tiene tipo. Desde ahi el solicitante imprime la hoja, la hace
   * firmar a los de su flujo y la envia; RRHH la registra cuando llega. Sin
   * jefe, confirmar es la aprobacion: desde ahi vale. Solo con el flujo
   * completo; RRHH no destraba lo que sigue en curso (ADR-099). Nadie confirma
   * lo suyo.
   */
  async confirmar(u: UsuarioSesion, id: number, calificacion?: Calificacion) {
    const permiso = await this.obtenerParaResolver(u, id);
    if (!tiene(u, 'permisos.gestionar')) throw new ForbiddenException('Lo confirma RR.HH.');
    noEsSuyo(u, permiso);
    const sinJefe = sinJefeListo(permiso);
    if (permiso.estado !== 'aprobado_jefe' && !sinJefe) this.exigirFlujoCompleto(permiso);
    if (permiso.confirmadoEn) throw new BadRequestException('Ya está confirmado: falta la hoja firmada y registrarlo');
    const tipo = await this.calificar(u, permiso, calificacion);
    // Solo si sigue sin confirmar: dos confirmaciones a la vez no avisan dos veces.
    const hecho = await this.prisma.client.permiso.updateMany({
      where: { id, estado: permiso.estado, confirmadoEn: null },
      data: { estado: 'aprobado_jefe', tipo, confirmadoPorId: u.id, confirmadoEn: new Date() },
    });
    if (hecho.count === 0) throw new BadRequestException('Esta solicitud ya fue resuelta');
    const r = await this.prisma.client.permiso.findUniqueOrThrow({ where: { id }, include: INCLUIR });
    await this.auditar(u, id, 'permiso.confirmar', {
      ...(sinJefe ? { sinJefe: true } : {}),
      ...(tipo !== permiso.tipo ? { calificacion: { de: permiso.tipo, a: tipo } } : {}),
    });
    // Ahora le toca al solicitante: imprimir la hoja, hacerla firmar y enviarla.
    await this.notificarSolicitante(permiso.solicitadoPorId, id, 'permiso_confirmado', tipo);
    // Sin jefe, la aprobacion es esta: recien ahora se entera el area y la lista fija,
    // ya con el tipo que le puso RRHH.
    if (sinJefe) await this.avisarAprobado({ ...permiso, tipo }, [u.id, permiso.solicitadoPorId]);
    return r;
  }

  /**
   * RRHH registra (ADR-099): con la hoja firmada que envio el solicitante, o
   * con la de papel si se la entregaron. Ahi termina el flujo: recien
   * entonces va al ERP, a la planilla y al saldo. Solo lo confirmado (ADR-100).
   * Nadie registra su propio permiso.
   */
  async registrar(u: UsuarioSesion, id: number, input: { hojaFirmada: boolean }) {
    const permiso = await this.obtenerParaResolver(u, id);
    if (!tiene(u, 'permisos.gestionar')) throw new ForbiddenException('Lo registra RR.HH.');
    noEsSuyo(u, permiso);
    // Sin jefe no hay "falta que lo apruebe su jefe": falta confirmarlo.
    if (permiso.estado !== 'aprobado_jefe' && !sinJefeListo(permiso)) this.exigirFlujoCompleto(permiso);
    if (permiso.estado !== 'aprobado_jefe' || !permiso.confirmadoEn) {
      throw new BadRequestException('Primero confírmalo: con eso el solicitante imprime la hoja, la hace firmar y la envía');
    }
    const enviada = permiso.hojaFirmada !== null;
    if (!enviada && !input.hojaFirmada) {
      throw new BadRequestException(
        `Falta la hoja de ${permiso.tipo === 'vacacion' ? 'vacación' : 'permiso'} firmada: que la envíe el solicitante, o marca que la tienes en papel`,
      );
    }
    const hecho = await this.prisma.client.permiso.updateMany({
      where: { id, estado: 'aprobado_jefe', confirmadoEn: { not: null } },
      data: { estado: 'aprobado', aprobadoRrhhPorId: u.id, aprobadoRrhhEn: new Date() },
    });
    if (hecho.count === 0) throw new BadRequestException('Esta solicitud ya fue resuelta');
    const r = await this.prisma.client.permiso.findUniqueOrThrow({ where: { id }, include: INCLUIR });
    await this.auditar(u, id, 'permiso.registrar', { hojaFirmada: enviada ? 'enviada' : 'papel' });
    await this.notificarSolicitante(permiso.solicitadoPorId, id, 'permiso_registrado', permiso.tipo);
    return r;
  }

  /**
   * El solicitante envia la hoja firmada (ADR-100): la foto o el PDF de la
   * hoja que imprimio despues de que RRHH confirmo, con las firmas de su
   * flujo. RRHH tambien la puede subir (la escaneo). Hasta el registro se
   * puede reemplazar; a RRHH le llega "por registrar".
   */
  async enviarHoja(u: UsuarioSesion, id: number, archivo: { mime: string; base64: string; nombre?: string }) {
    const permiso = await this.obtener(u, id);
    const propio = esSuyo(u, permiso);
    if (!propio && !tiene(u, 'permisos.gestionar')) throw new ForbiddenException('La hoja firmada la envía quien pidió el permiso');
    if (permiso.estado === 'aprobado') throw new BadRequestException('Ya está registrado: la hoja quedó archivada');
    if (permiso.estado !== 'aprobado_jefe' || !permiso.confirmadoEn) {
      throw new BadRequestException('La hoja se imprime y se envía cuando RR.HH. confirma el permiso');
    }
    if (!MIMES_HOJA.has(archivo.mime)) throw new BadRequestException('La hoja tiene que ser una foto (JPG, PNG o WebP) o un PDF');
    const datos = Buffer.from(archivo.base64, 'base64');
    if (datos.length === 0 || datos.length > MAX_HOJA_BYTES) throw new BadRequestException('La hoja puede pesar hasta 5 MB');
    const extension = archivo.mime === 'application/pdf' ? 'pdf' : archivo.mime.split('/')[1]!.replace('jpeg', 'jpg');
    // Con la extension de lo que se guarda: la web manda las fotos ya pasadas a JPG.
    const base = (archivo.nombre?.trim() ?? '').replace(/\.[^./\\]*$/, '').slice(0, 100) || `hoja-firmada-${String(id).padStart(6, '0')}`;
    const nombreArchivo = `${base}.${extension}`;
    const subido = new Date();
    // El permiso tiene que seguir confirmado sin registrar en la misma
    // transaccion: si RRHH lo registra o lo rechaza en ese momento, no se pisa
    // la hoja archivada. El update no cambia nada, solo traba la fila.
    await this.prisma.client.$transaction(
      async (tx) => {
        const sigue = await tx.permiso.updateMany({
          where: { id, estado: 'aprobado_jefe', confirmadoEn: { not: null } },
          data: { confirmadoEn: permiso.confirmadoEn },
        });
        if (sigue.count === 0) throw new BadRequestException('Esta solicitud ya fue resuelta');
        await tx.permisoHoja.upsert({
          where: { permisoId: id },
          create: { permisoId: id, mime: archivo.mime, nombreArchivo, tamano: datos.length, datos, subidoPorId: u.id, subido },
          update: { mime: archivo.mime, nombreArchivo, tamano: datos.length, datos, subidoPorId: u.id, subido },
        });
      },
      // Hasta 5 MB con el servidor cargado tarda: sin esto Prisma corta a los 5 s y da 500.
      { maxWait: 10_000, timeout: 30_000 },
    );
    await this.auditar(u, id, 'permiso.hoja_firmada', { mime: archivo.mime, tamano: datos.length, reemplaza: permiso.hojaFirmada !== null });
    // La envio el solicitante: RRHH ya la puede registrar.
    if (propio) {
      await this.notificarRrhh(u.empresaId, { permisoId: id, tipo: permiso.tipo, de: permiso.empleado.nombre }, 'permiso_hoja_firmada');
    }
    return this.prisma.client.permiso.findUniqueOrThrow({ where: { id }, include: INCLUIR });
  }

  /** Los bytes de la hoja firmada: para quien ve el permiso (el hilo). */
  async hojaFirmada(u: UsuarioSesion, id: number) {
    const permiso = await this.obtener(u, id);
    await this.exigirVerHilo(
      u,
      permiso.empleadoId,
      permiso.empleado.areaId,
      permiso.solicitadoPorId,
      permiso.aprobadorAreaId,
      permiso.aprobadorUsuarioIds,
      permiso.vistoBuenoUsuarioIds,
    );
    const hoja = await this.prisma.client.permisoHoja.findUnique({ where: { permisoId: id } });
    if (!hoja) throw new NotFoundException('Todavía no envió la hoja firmada');
    return hoja;
  }

  /** Lo que sigue en curso no lo confirma ni lo registra RRHH (ADR-099): dice que falta. */
  private exigirFlujoCompleto(permiso: { estado: EstadoPermiso; aprobadorUsuarioIds: number[]; vistoBuenoUsuarioIds: number[]; vistoBuenoEn: Date | null; vistoBuenoVia: string | null }): never {
    if (permiso.estado === 'solicitado') {
      throw new BadRequestException(
        esperaVistoBueno(permiso)
          ? `Todavía está en curso: falta el visto bueno (${permiso.vistoBuenoVia ?? 'de su sede'})`
          : 'Todavía está en curso: falta que lo apruebe su jefe',
      );
    }
    throw new BadRequestException(`El permiso esta en estado ${permiso.estado}`);
  }

  /**
   * Visto bueno de quien coordina la sede (ADR-097): confirma que el turno o el
   * trabajo queda cubierto. Con el, la solicitud pasa al jefe (o a RRHH si no
   * tiene). Lo da quien quedo anotado al crear; RRHH puede destrabarlo.
   */
  async darVistoBueno(u: UsuarioSesion, id: number) {
    const permiso = await this.obtenerParaResolver(u, id);
    if (!esperaVistoBueno(permiso)) throw new BadRequestException('Esta solicitud no espera visto bueno');
    this.autorizarVistoBueno(u, permiso);
    // Solo si sigue esperando: dos que lo dan a la vez (o un rechazo en el medio)
    // no avisan dos veces al jefe.
    const hecho = await this.prisma.client.permiso.updateMany({
      where: { id, estado: 'solicitado', vistoBuenoEn: null },
      data: { vistoBuenoPorId: u.id, vistoBuenoEn: new Date() },
    });
    if (hecho.count === 0) throw new BadRequestException('Esta solicitud ya no espera visto bueno');
    const r = await this.prisma.client.permiso.findUniqueOrThrow({ where: { id }, include: INCLUIR });
    await this.auditar(u, id, 'permiso.visto_bueno');
    await this.notificarJefes(permiso.aprobadorUsuarioIds, u.empresaId, await this.datosDelAviso(permiso));
    await this.notificarSolicitante(permiso.solicitadoPorId, id, 'permiso_avanza', permiso.tipo);
    return r;
  }

  /** El visto bueno lo da quien quedo anotado; RRHH no lo da por otro (ADR-099). */
  private autorizarVistoBueno(
    u: UsuarioSesion,
    p: { empleadoId: number; solicitadoPorId: number; vistoBuenoUsuarioIds: number[]; vistoBuenoVia: string | null },
  ): void {
    noEsSuyo(u, p);
    if (p.vistoBuenoUsuarioIds.includes(u.id)) return;
    throw new ForbiddenException(`El visto bueno lo da ${p.vistoBuenoVia ?? 'quien coordina la sede'}`);
  }

  /**
   * El tipo con que queda un permiso en la aprobacion final (ADR-063). Un
   * permiso sin calificar necesita que RRHH elija; uno ya calificado puede
   * cambiar de tipo, salvo una vacacion. "A cuenta de vacacion" mira el saldo.
   */
  private async calificar(
    u: UsuarioSesion,
    permiso: { id: number; tipo: TipoPermiso; empleadoId: number; fechaDesde: Date; fechaHasta: Date; medioDia: boolean; horaDesde: string | null },
    calificacion?: Calificacion,
  ): Promise<TipoPermiso> {
    if (permiso.tipo === 'vacacion') {
      if (calificacion) throw new BadRequestException('Una vacación no se califica: si no corresponde, recházala');
      return permiso.tipo;
    }
    if (!calificacion) {
      if (permiso.tipo === 'permiso') {
        throw new BadRequestException('Califica el permiso antes de confirmarlo: con goce, sin goce, licencia médica, a cuenta de vacación, compensación u otro');
      }
      return permiso.tipo;
    }
    if (calificacion === 'a_cuenta_vacacion' && (permiso.horaDesde || permiso.medioDia)) {
      throw new BadRequestException(
        `Un permiso ${permiso.horaDesde ? 'por horas' : 'de medio día'} no va a cuenta de vacación (las vacaciones se toman por días completos): elige con goce, sin goce, licencia médica, compensación u otro`,
      );
    }
    if (calificacion === 'a_cuenta_vacacion' && permiso.tipo !== 'a_cuenta_vacacion') {
      const previa = await this.vacaciones.previa(u, {
        empleadoId: permiso.empleadoId,
        tipo: 'a_cuenta_vacacion',
        desde: iso(permiso.fechaDesde),
        hasta: iso(permiso.fechaHasta),
        medioDia: permiso.medioDia,
        excluirId: permiso.id,
        sinAnticipacion: true,
      });
      if (previa.aplica && previa.bloqueos.length > 0) {
        throw new BadRequestException(`No se puede tomar a cuenta de vacación: ${previa.bloqueos.join(' ')}`);
      }
    }
    return calificacion;
  }

  async rechazar(u: UsuarioSesion, id: number, motivo: string) {
    const permiso = await this.obtenerParaResolver(u, id);
    if (permiso.estado !== 'solicitado' && permiso.estado !== 'aprobado_jefe') {
      throw new BadRequestException(`El permiso esta en estado ${permiso.estado}`);
    }
    // Esperando el visto bueno, el rechazo es de quien coordina la sede (ADR-097);
    // esperando al jefe, del jefe (o de alguien arriba en su cadena). RRHH
    // rechaza al confirmar o al registrar: aprobado por el jefe, o sin jefe
    // (ADR-099, ADR-100).
    const etapa = esperaVistoBueno(permiso)
      ? 'visto_bueno'
      : permiso.estado === 'solicitado' && permiso.aprobadorUsuarioIds.length > 0
        ? 'jefe'
        : 'rrhh';
    if (etapa === 'visto_bueno') this.autorizarVistoBueno(u, permiso);
    else if (etapa === 'jefe') {
      await this.autorizarEtapaJefe(u, permiso);
      // Con varios cargos y un puesto con la ultima palabra (ADR-131, fase 4), los
      // demas jefes dan su ok (con una observacion); el que decide es ese puesto.
      const grupos = gruposDe(permiso.gruposAprobacion);
      const final = grupos.find((g) => g.final);
      if (final && !final.usuarioIds.includes(u.id) && grupos.some((g) => !g.final && g.usuarioIds.includes(u.id))) {
        throw new ForbiddenException(`Tu parte es dar el ok (con una observación si quieres): decide ${final.via}`);
      }
      // Quien da la conformidad (2026-11-27) solo da su ok: el rechazo es de los jefes.
      const jefesDe = grupos.filter((g) => !g.conformidad);
      if (grupos.some((g) => g.conformidad && g.usuarioIds.includes(u.id)) && !jefesDe.some((g) => g.usuarioIds.includes(u.id))) {
        throw new ForbiddenException(`Tu parte es dar la conformidad (con una observación si quieres): decide ${jefesDe.map((g) => g.via).join(' y ')}`);
      }
    }
    else if (!tiene(u, 'permisos.gestionar')) throw new ForbiddenException('Lo registra (o lo rechaza) RR.HH.');
    else noEsSuyo(u, permiso);

    const ahora = new Date();
    // Solo si sigue en la etapa que se reviso (otro pudo resolverla en el medio).
    const hecho = await this.prisma.client.permiso.updateMany({
      where: {
        id,
        estado: permiso.estado,
        ...(etapa === 'visto_bueno' ? { vistoBuenoEn: null } : {}),
      },
      data: {
        estado: 'rechazado',
        etapaRechazo: etapa,
        rechazoMotivo: motivo,
        ...(etapa === 'visto_bueno'
          ? { vistoBuenoPorId: u.id, vistoBuenoEn: ahora }
          : etapa === 'jefe'
            ? { aprobadoJefePorId: u.id, aprobadoJefeEn: ahora }
            : { aprobadoRrhhPorId: u.id, aprobadoRrhhEn: ahora }),
      },
    });
    if (hecho.count === 0) throw new BadRequestException('Esta solicitud ya fue resuelta');
    const r = await this.prisma.client.permiso.findUniqueOrThrow({ where: { id }, include: INCLUIR });
    await this.auditar(u, id, `permiso.rechazar_${etapa}`, { motivo });
    await this.notificarSolicitante(permiso.solicitadoPorId, id, 'permiso_rechazado', permiso.tipo);
    // RRHH no lo registro: deja de valer en la asistencia; el jefe que lo aprobo se entera.
    if (etapa === 'rrhh' && permiso.aprobadoJefePorId && permiso.aprobadoJefePorId !== u.id) {
      await this.avisar([permiso.aprobadoJefePorId], u.empresaId, 'permiso_no_registrado', {
        permisoId: id,
        tipo: permiso.tipo,
        de: permiso.empleado.nombre,
      });
    }
    // Si ya valia, tambien los demas que sabian que estaba aprobado (el jefe ya tiene el suyo).
    if (etapa === 'rrhh' && permiso.estado === 'aprobado_jefe') {
      await this.avisarAnulado(permiso, 'rrhh', [u.id, ...(permiso.aprobadoJefePorId ? [permiso.aprobadoJefePorId] : [])]);
    }
    return r;
  }

  async cancelar(u: UsuarioSesion, id: number) {
    const permiso = await this.obtener(u, id);
    if (permiso.solicitadoPorId !== u.id)
      throw new ForbiddenException('Solo el solicitante puede cancelar');
    if (permiso.estado === 'rechazado' || permiso.estado === 'cancelado') {
      throw new BadRequestException('El permiso ya esta cerrado');
    }
    // Registrado ya fue al ERP, a la planilla y al saldo (ADR-099): la web y
    // la app no lo ofrecen, y la API tampoco lo deja.
    if (permiso.estado === 'aprobado') {
      throw new BadRequestException('Ya está registrado: si no lo vas a usar, avísale a RR.HH.');
    }
    // Solo si sigue en tramite: si RRHH lo registra en ese momento, no se cancela.
    const hecho = await this.prisma.client.permiso.updateMany({
      where: { id, estado: { in: ['solicitado', 'aprobado_jefe'] } },
      data: { estado: 'cancelado' },
    });
    if (hecho.count === 0) throw new BadRequestException('Esta solicitud ya fue resuelta');
    const r = await this.prisma.client.permiso.findUniqueOrThrow({ where: { id }, include: INCLUIR });
    await this.auditar(u, id, 'permiso.cancelar');
    // Ya valia (lo aprobo el jefe, o RRHH lo confirmo sin jefe): se enteran los que lo sabian.
    if (permiso.estado === 'aprobado_jefe') await this.avisarAnulado(permiso, 'cancelado', [u.id]);
    return r;
  }

  /**
   * Historial: todo lo que paso, no solo lo pendiente. Un permiso aprobado
   * desaparecia de la bandeja y no quedaba a la vista en ningun lado, asi que
   * no se podia responder "cuando se aprobo el de fulano y con que motivo".
   * Devuelve la hora de cada etapa y cuanto tardo, ademas del criterio
   * (motivo del solicitante, motivo del rechazo y si hubo conversacion).
   */
  async historial(u: UsuarioSesion, f: HistorialFiltros) {
    const db = this.prisma.client;
    const alcance = await this.alcanceDeLectura(u);
    if (alcance === null) return [];

    const q = f.q?.trim();
    // Los filtros van dentro de AND: tanto el alcance del rol como la busqueda
    // libre usan OR, y si se mezclaran en el mismo objeto uno pisaria al otro
    // (un jefe buscando texto terminaria viendo toda la empresa).
    const permisos = await db.permiso.findMany({
      where: {
        empresaId: u.empresaId,
        AND: [
          alcance,
          ...(f.estado ? [{ estado: f.estado }] : []),
          ...(f.tipo ? [{ tipo: f.tipo }] : []),
          ...(f.empleadoId ? [{ empleadoId: f.empleadoId }] : []),
          ...(f.areaId ? [{ empleado: { areaId: f.areaId } }] : []),
          ...this.rangoDeFechas(f),
          ...(q
            ? [
                {
                  OR: [
                    { empleado: { nombre: { contains: q, mode: 'insensitive' as const } } },
                    { motivo: { contains: q, mode: 'insensitive' as const } },
                  ],
                },
              ]
            : []),
        ],
      },
      include: { ...INCLUIR, _count: { select: { mensajes: true } } },
      orderBy: [{ fechaDesde: 'desc' }, { id: 'desc' }],
      take: 500,
    });

    const horas = (a: Date | null, b: Date | null): number | null =>
      a && b ? Math.round(((b.getTime() - a.getTime()) / 3_600_000) * 10) / 10 : null;

    // conEtapa agrega tieneJefe, que es lo que dibuja el camino en la tabla.
    return (this.conEtapa(permisos)).map((p) => ({
      ...p,
      mensajes: p._count.mensajes,
      // Cuanto tardo cada escalon: sirve para ver donde se traban las cosas.
      horasHastaJefe: horas(p.creado, p.aprobadoJefeEn),
      horasHastaRrhh: horas(p.aprobadoJefeEn ?? p.creado, p.aprobadoRrhhEn),
      horasTotal: horas(p.creado, p.aprobadoRrhhEn),
    }));
  }

  /**
   * El periodo puede mirar tres cosas distintas y la diferencia importa: un
   * permiso pedido y aprobado hoy pero tomado en octubre no aparece si solo
   * se miran los dias del permiso, y justamente esos son los que se auditan.
   */
  private rangoDeFechas(f: HistorialFiltros): Prisma.PermisoWhereInput[] {
    if (!f.desde && !f.hasta) return [];
    const desde = f.desde ? new Date(`${f.desde}T00:00:00Z`) : undefined;
    // Hasta el final del dia, si no un permiso aprobado a las 15:00 se escapa.
    const hasta = f.hasta ? new Date(`${f.hasta}T23:59:59.999Z`) : undefined;

    if (f.eje === 'solicitud') {
      return [{ creado: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } }];
    }
    if (f.eje === 'aprobacion') {
      // Vale la firma final de RRHH; si no llego, la del jefe; sin jefe, la
      // confirmacion de RRHH, que es la aprobacion (ADR-100); y si tampoco, la
      // del visto bueno: asi tambien entran los rechazos de las primeras etapas.
      const rango = { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) };
      return [
        {
          OR: [
            { aprobadoRrhhEn: rango },
            { aprobadoRrhhEn: null, aprobadoJefeEn: rango },
            { aprobadoRrhhEn: null, aprobadoJefeEn: null, confirmadoEn: rango },
            { aprobadoRrhhEn: null, aprobadoJefeEn: null, confirmadoEn: null, vistoBuenoEn: rango },
          ],
        },
      ];
    }
    // Por defecto, solapamiento con los dias del permiso: uno que arranca en
    // septiembre y termina en octubre cuenta para los dos meses.
    return [
      ...(desde ? [{ fechaHasta: { gte: desde } }] : []),
      ...(f.hasta ? [{ fechaDesde: { lte: new Date(`${f.hasta}T00:00:00Z`) } }] : []),
    ];
  }

  private async alcanceDeLectura(u: UsuarioSesion): Promise<Prisma.PermisoWhereInput | null> {
    if (tiene(u, 'permisos.gestionar')) return {};
    if (tiene(u, 'permisos.aprobar')) {
      // Ve lo de su gente a cargo (ADR-024), lo que le toco aprobar, y lo suyo.
      const equipo = await this.areas.equipoDe(u.empresaId, u.id);
      return {
        OR: [
          { empleadoId: { in: equipo.empleadoIds } },
          { aprobadorUsuarioIds: { has: u.id } },
          { vistoBuenoUsuarioIds: { has: u.id } },
          ...(u.empleadoId ? [{ empleadoId: u.empleadoId }] : []),
        ],
      };
    }
    // Lo suyo y, si coordina una sede, las solicitudes a las que le toco dar el visto bueno (ADR-097).
    return { OR: [{ vistoBuenoUsuarioIds: { has: u.id } }, ...(u.empleadoId ? [{ empleadoId: u.empleadoId }] : [])] };
  }

  /**
   * Por quien va a pasar la solicitud, para mostrarlo ANTES de enviarla: quien
   * pide no deberia tener que adivinar a que buzon cae su permiso.
   * rrhh/admin pueden consultar la de otro empleado (alta directa).
   */
  async cadenaDe(u: UsuarioSesion, empleadoId?: number) {
    const db = this.prisma.client;
    const esGestor = tiene(u, 'permisos.gestionar');
    const id = esGestor && empleadoId ? empleadoId : u.empleadoId;
    const rrhh = await db.usuario.findMany({
      where: { empresaId: u.empresaId, rol: await this.rolDeRrhh(u.empresaId), activo: true },
      select: { nombreCompleto: true, email: true },
      orderBy: { id: 'asc' },
    });
    if (!id) return { empleado: null, area: null, jefes: [], rrhh };
    const empleado = await db.empleado.findFirst({
      where: { id, empresaId: u.empresaId },
      select: {
        id: true,
        nombre: true,
        areaId: true,
        area: { select: { id: true, nombre: true, color: true } },
        ...FICHA_FOTO,
      },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    // Quien la recibe: la cadena de mando del organigrama (ADR-024), y antes, el visto bueno (ADR-097).
    const [aprobador, vistoBueno] = await Promise.all([
      this.areas.aprobadorDe(u.empresaId, empleado.id, u.id),
      this.areas.vistoBuenoDe(u.empresaId, empleado.id, u.id),
    ]);
    return {
      empleado: { id: empleado.id, nombre: empleado.nombre, fotoUrl: fotoDeEmpleado(empleado) },
      area: empleado.area,
      jefes: (aprobador?.personas ?? []).map((p) => ({
        id: p.usuarioId!,
        nombreCompleto: p.nombre,
        email: '',
        esSuplente: false,
        cargo: p.cargo,
        fotoUrl: p.fotoUrl ?? null,
      })),
      // Como se llama la etapa: el cargo de arriba, o "Jefe de <area>".
      etapa: aprobador?.etiqueta ?? null,
      apruebaVia:
        aprobador && aprobador.via.tipo !== 'cargo' && aprobador.areaId !== empleado.areaId
          ? { id: aprobador.areaId!, nombre: aprobador.via.nombre }
          : null,
      // Sin personas: el cargo pide visto bueno pero en su sede no hay quien lo de.
      vistoBueno: vistoBueno?.usuarioIds.length
        ? {
            etapa: vistoBueno.etiqueta,
            personas: vistoBueno.personas.map((p) => ({
              id: p.usuarioId!,
              nombreCompleto: p.nombre,
              email: '',
              esSuplente: !!p.suplente,
              cargo: p.cargo,
              fotoUrl: p.fotoUrl ?? null,
            })),
          }
        : null,
      rrhh,
    };
  }

  /**
   * Detalle completo para la pagina del permiso: la solicitud, su hilo y la
   * cadena de aprobacion con nombres. La cadena va aunque el permiso todavia
   * no haya avanzado, para que el solicitante vea de antemano por quien pasa.
   */
  async detalle(u: UsuarioSesion, id: number) {
    const permiso = await this.obtener(u, id);
    await this.exigirVerHilo(
      u,
      permiso.empleadoId,
      permiso.empleado.areaId,
      permiso.solicitadoPorId,
      permiso.aprobadorAreaId,
      permiso.aprobadorUsuarioIds,
      permiso.vistoBuenoUsuarioIds,
    );
    const db = this.prisma.client;
    // Lo propio no se aprueba ni se le da el visto bueno (ver noEsSuyo).
    const propio = esSuyo(u, permiso);
    // El visto bueno lo da quien quedo anotado (ADR-097); RRHH no (ADR-099).
    const puedoDarVistoBueno = !propio && esperaVistoBueno(permiso) && permiso.vistoBuenoUsuarioIds.includes(u.id);
    const comoRrhh = !propio && tiene(u, 'permisos.gestionar');
    // RRHH confirma cuando el flujo termino (aprobado por el jefe, o sin jefe y
    // con el visto bueno) y registra lo confirmado (ADR-100).
    const puedoConfirmar = comoRrhh && ((permiso.estado === 'aprobado_jefe' && !permiso.confirmadoEn) || sinJefeListo(permiso));
    const puedoRegistrar = comoRrhh && permiso.estado === 'aprobado_jefe' && !!permiso.confirmadoEn;
    // La hoja firmada la envia el solicitante (o RRHH, si la escaneo) desde que se confirma.
    const puedoEnviarHoja = (propio || tiene(u, 'permisos.gestionar')) && permiso.estado === 'aprobado_jefe' && !!permiso.confirmadoEn;
    // Puede resolver la etapa 1 quien quedo anotado como aprobador o alguien mas arriba en la cadena.
    const puedoAprobarEtapa1 =
      !propio &&
      !esperaVistoBueno(permiso) &&
      permiso.estado === 'solicitado' &&
      permiso.aprobadorUsuarioIds.length > 0 &&
      (permiso.aprobadorUsuarioIds.includes(u.id) ||
        (await this.areas.cadenaDeMando(u.empresaId, permiso.empleadoId)).includes(u.id));
    // Si la etapa del jefe la resolvio alguien de mas arriba en la cadena (no
    // quien quedo anotado), la hoja y el camino dicen su cargo, no el del jefe directo.
    const porEncima = permiso.aprobadoJefePorId !== null && !permiso.aprobadorUsuarioIds.includes(permiso.aprobadoJefePorId);
    const [mensajes, area, aprobadores, rrhh, correcciones, empresa, vistoBueno, quienAprobo, eliminada] = await Promise.all([
      db.permisoMensaje.findMany({
        where: { permisoId: id },
        orderBy: { creado: 'asc' },
        include: { usuario: { select: { nombreCompleto: true, email: true, rol: true, ...EMPLEADO_FOTO } } },
      }),
      permiso.empleado.areaId
        ? db.area.findUnique({
            where: { id: permiso.empleado.areaId },
            select: { id: true, nombre: true, color: true },
          })
        : null,
      // Quienes quedaron anotados para la etapa 1 al crear (ADR-024).
      db.usuario.findMany({
        where: { id: { in: permiso.aprobadorUsuarioIds } },
        select: { id: true, nombreCompleto: true, email: true },
        orderBy: { id: 'asc' },
      }),
      db.usuario.findMany({
        where: { empresaId: u.empresaId, rol: await this.rolDeRrhh(u.empresaId), activo: true },
        select: { nombreCompleto: true, email: true },
        orderBy: { id: 'asc' },
      }),
      // Las correcciones viven en auditoria: no hace falta otra tabla para
      // contar la historia del documento.
      db.auditoria.findMany({
        where: { entidad: 'permiso', entidadId: String(id), accion: 'permiso.corregir' },
        orderBy: { cuando: 'asc' },
        include: { usuario: { select: { nombreCompleto: true, email: true } } },
      }),
      // Membrete de la hoja impresa.
      db.empresa.findUnique({ where: { id: u.empresaId }, select: { nombre: true } }),
      // Quienes quedaron anotados para el visto bueno (ADR-097).
      db.usuario.findMany({
        where: { id: { in: permiso.vistoBuenoUsuarioIds } },
        select: { id: true, nombreCompleto: true, email: true },
        orderBy: { id: 'asc' },
      }),
      porEncima
        ? db.usuario.findUnique({
            where: { id: permiso.aprobadoJefePorId! },
            select: { empleado: { select: { ficha: { select: { cargo: true } } } } },
          })
        : null,
      // Cancelada por RR.HH. al eliminarla (2026-12-09): quien, cuando y por que.
      permiso.estado === 'cancelado'
        ? db.auditoria.findFirst({
            where: { entidad: 'permiso', entidadId: String(id), accion: 'permiso.eliminar' },
            orderBy: { cuando: 'desc' },
            include: { usuario: { select: { nombreCompleto: true, email: true } } },
          })
        : null,
    ]);
    const [conDias] = await this.conHabiles(u.empresaId, [permiso]);
    const razonEliminada = (eliminada?.despues as Record<string, unknown> | null)?.['razon'];
    const detalle = {
      ...permiso,
      diasHabiles: conDias?.diasHabiles ?? null,
      empresa,
      puedoAprobarEtapa1,
      puedoDarVistoBueno,
      puedoConfirmar,
      puedoRegistrar,
      puedoEnviarHoja,
      aprobadoJefeCargo: quienAprobo?.empleado?.ficha?.cargo?.trim() || null,
      vistoBueno: estadoVistoBueno(permiso),
      mensajes,
      eliminacion: eliminada
        ? { cuando: eliminada.cuando, por: eliminada.usuario, razon: typeof razonEliminada === 'string' ? razonEliminada : '' }
        : null,
      correcciones: correcciones.map((c) => {
        const { razon, ...campos } = (c.despues ?? {}) as Record<string, unknown>;
        return {
          id: c.id,
          cuando: c.cuando,
          por: c.usuario,
          razon: typeof razon === 'string' ? razon : '',
          // [{campo, antes, despues}] para pintarlo como una lista simple.
          cambios: Object.keys(campos).map((campo) => ({
            campo,
            antes: (c.antes as Record<string, unknown> | null)?.[campo] ?? null,
            despues: campos[campo] ?? null,
          })),
        };
      }),
      cadena: {
        area,
        // Sin nadie anotado la etapa 1 no existe: el permiso va directo a RRHH.
        jefes: aprobadores.map((a) => ({ ...a, esSuplente: false })),
        etapa: permiso.aprobadorVia,
        apruebaVia: null,
        rrhh,
        vistoBueno:
          permiso.vistoBuenoUsuarioIds.length > 0
            ? { etapa: permiso.vistoBuenoVia, personas: vistoBueno.map((p) => ({ ...p, esSuplente: false })) }
            : null,
      },
    };
    // El recorrido con quien y cuando, y lo que sigue para quien lo pidio (ADR-109): lo muestra la app.
    return { ...detalle, recorrido: recorridoPermiso(detalle), siguiente: siguientePaso(detalle, await this.zona(u.empresaId)) };
  }

  /** Mensaje del hilo (estilo correo). Solo escriben los de la cadena. */
  async agregarMensaje(u: UsuarioSesion, id: number, cuerpo: string) {
    const permiso = await this.obtener(u, id);
    await this.exigirVerHilo(
      u,
      permiso.empleadoId,
      permiso.empleado.areaId,
      permiso.solicitadoPorId,
      permiso.aprobadorAreaId,
      permiso.aprobadorUsuarioIds,
      permiso.vistoBuenoUsuarioIds,
    );
    const mensaje = await this.prisma.client.permisoMensaje.create({
      data: { permisoId: id, usuarioId: u.id, cuerpo },
      include: { usuario: { select: { nombreCompleto: true, email: true, rol: true, ...EMPLEADO_FOTO } } },
    });
    await this.auditar(u, id, 'permiso.mensaje');
    return mensaje;
  }

  /**
   * Los numeritos del menu, la campana y "Pendiente de mi": todo lo que espera
   * mi aprobacion, sin lo mio (permisos y vacaciones; anticipos y prestamos si
   * los apruebo; horas extra si las aprueba mi rol), por tipo, y los avisos
   * sin leer.
   */
  async resumen(u: UsuarioSesion): Promise<{
    bandeja: number;
    porTipo: { permisos: number; adelantos: number; horasExtra: number };
    noLeidas: number;
  }> {
    const db = this.prisma.client;
    const noEsMio = u.empleadoId ? { empleadoId: { not: u.empleadoId } } : {};
    const [permisos, adelantos, horasExtra, noLeidas] = await Promise.all([
      // Lo confirmado que espera la hoja firmada no es tarea de RRHH todavia (ADR-100).
      this.bandeja(u).then((b) => b.filter((p) => !(p.estado === 'aprobado_jefe' && p.confirmadoEn && !p.hojaFirmada)).length),
      tiene(u, 'adelantos.aprobar')
        ? db.adelanto.count({ where: { empresaId: u.empresaId, estado: 'solicitado', ...noEsMio } })
        : Promise.resolve(0),
      tiene(u, 'permisos.gestionar')
        ? db.horaExtra.count({ where: { empresaId: u.empresaId, estado: 'solicitada', ...noEsMio } })
        : Promise.resolve(0),
      db.notificacionOutbox.count({
        where: { usuarioId: u.id, canal: 'inapp', leida: null, estado: 'enviado' },
      }),
    ]);
    return { bandeja: permisos + adelantos + horasExtra, porTipo: { permisos, adelantos, horasExtra }, noLeidas };
  }

  async notificaciones(u: UsuarioSesion) {
    return this.prisma.client.notificacionOutbox.findMany({
      // Los recordatorios quedan 'pendiente' hasta su hora: no se muestran antes.
      where: { usuarioId: u.id, canal: 'inapp', estado: 'enviado' },
      orderBy: [{ enviadoEn: 'desc' }, { id: 'desc' }],
      take: 20,
    });
  }

  async marcarLeidas(u: UsuarioSesion): Promise<void> {
    await this.prisma.client.notificacionOutbox.updateMany({
      where: { usuarioId: u.id, canal: 'inapp', leida: null, estado: 'enviado' },
      data: { leida: new Date() },
    });
  }

  // ---------- privados ----------

  private async obtener(u: UsuarioSesion, id: number) {
    const permiso = await this.prisma.client.permiso.findFirst({
      where: { id, empresaId: u.empresaId },
      include: INCLUIR,
    });
    if (!permiso) throw new NotFoundException();
    return permiso;
  }

  /**
   * Para aprobar o rechazar: quien no esta en la linea del permiso (RRHH,
   * el aprobador anotado o la cadena de mando del empleado) recibe "no
   * encontrado", sin saber en que estado esta ni de quien es.
   */
  private async obtenerParaResolver(u: UsuarioSesion, id: number) {
    const permiso = await this.obtener(u, id);
    if (tiene(u, 'permisos.gestionar') || permiso.aprobadorUsuarioIds.includes(u.id)) return permiso;
    if (permiso.vistoBuenoUsuarioIds.includes(u.id)) return permiso;
    const cadena = await this.areas.cadenaDeMando(u.empresaId, permiso.empleadoId);
    if (!cadena.includes(u.id)) throw new NotFoundException();
    return permiso;
  }

  /**
   * El hilo es privado: solo la linea que interviene en el permiso — el
   * empleado, quien lo solicito por el, el jefe de su area y rrhh/admin.
   * Un jefe de OTRA area no lo ve, aunque tenga el rol.
   */
  private async exigirVerHilo(
    u: UsuarioSesion,
    empleadoId: number,
    areaId: number | null,
    solicitadoPorId: number,
    _aprobadorAreaId: number | null = null,
    aprobadorUsuarioIds: number[] = [],
    vistoBuenoUsuarioIds: number[] = [],
  ): Promise<void> {
    if (tiene(u, 'permisos.gestionar')) return;
    if (u.empleadoId === empleadoId || u.id === solicitadoPorId) return;
    if (aprobadorUsuarioIds.includes(u.id) || vistoBuenoUsuarioIds.includes(u.id)) return;
    if (tiene(u, 'permisos.aprobar')) {
      // Esta por encima en la cadena de mando del solicitante (ADR-024).
      const cadena = await this.areas.cadenaDeMando(u.empresaId, empleadoId);
      if (cadena.includes(u.id)) return;
    }
    throw new ForbiddenException('Este permiso no es tuyo ni de tu area');
  }

  /**
   * La etapa 1 la resuelve quien quedo anotado como aprobador (ADR-024), o
   * alguien mas arriba en la cadena de mando del solicitante (si el jefe
   * directo esta de viaje, su jefe puede destrabar). RRHH no (ADR-099).
   */
  private async autorizarEtapaJefe(
    u: UsuarioSesion,
    p: { empleadoId: number; solicitadoPorId: number; aprobadorUsuarioIds: number[] },
  ): Promise<void> {
    noEsSuyo(u, p);
    if (p.aprobadorUsuarioIds.includes(u.id)) return;
    // RRHH no aprueba por el jefe (ADR-099): si el jefe no esta, aprueba alguien
    // mas arriba en la cadena de mando del empleado.
    const cadena = await this.areas.cadenaDeMando(u.empresaId, p.empleadoId);
    if (!cadena.includes(u.id)) {
      throw new ForbiddenException('No te toca aprobar este permiso');
    }
  }

  // Los payloads llevan tipo y empleado para que el aviso diga de que se trata.

  /**
   * De que se trata el aviso de un permiso (ADR-114): quien, el tipo y cuando
   * falta: los dias habiles con sus fechas, medio dia (manana o tarde) o de
   * que hora a que hora. El motivo no va: el aviso se lee en la pantalla
   * bloqueada del celular. El texto lo arma `textoDeAviso` (y la web y la app).
   */
  private async datosDelAviso(permiso: PermisoDelAviso): Promise<DatosAviso> {
    const base = {
      permisoId: permiso.id,
      tipo: permiso.tipo,
      de: permiso.empleado.nombre,
      desde: iso(permiso.fechaDesde),
      hasta: iso(permiso.fechaHasta),
    };
    if (permiso.horaDesde && permiso.horaHasta) {
      return { ...base, horaDesde: permiso.horaDesde, horaHasta: permiso.horaHasta, minutos: permiso.minutos ?? 0 };
    }
    const [dias] = await this.vacaciones.habilesDe(permiso.empresaId, [permiso]);
    return {
      ...base,
      dias: dias ?? 0,
      ...(permiso.medioDia && permiso.fechaDesde.getTime() === permiso.fechaHasta.getTime()
        ? { medioDia: true, ...(permiso.mitad ? { mitad: permiso.mitad } : {}) }
        : {}),
    };
  }

  /** Un aviso de la campana (y del celular) a cada uno de esos usuarios. */
  private async avisar(
    usuarioIds: number[],
    empresaId: number,
    plantilla: string,
    payload: DatosAviso,
  ): Promise<void> {
    if (usuarioIds.length === 0) return;
    await this.prisma.client.notificacionOutbox.createMany({
      data: usuarioIds.map((id) => ({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: id,
        destinatario: String(id),
        plantilla,
        payload,
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
  }

  private async notificarJefes(usuarioIds: number[], empresaId: number, datos: DatosAviso): Promise<void> {
    if (usuarioIds.length === 0) {
      await this.notificarRrhh(empresaId, datos);
      return;
    }
    await this.prisma.client.notificacionOutbox.createMany({
      data: usuarioIds.map((id) => ({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: id,
        destinatario: String(id),
        plantilla: 'permiso_pendiente',
        payload: datos,
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
  }

  /**
   * Quienes son "RR.HH." en la cadena y en los avisos: solo el rol RRHH, no los
   * admin (decisiones del usuario, 2026-10-30); si nadie tiene el rol, los
   * admin, para que la etapa de registro no quede sin nadie.
   */
  private async rolDeRrhh(empresaId: number): Promise<'rrhh' | 'admin'> {
    const n = await this.prisma.client.usuario.count({ where: { empresaId, rol: 'rrhh', activo: true } });
    return n > 0 ? 'rrhh' : 'admin';
  }

  /** Aviso a RRHH (ver rolDeRrhh). Devuelve a quienes aviso. */
  private async notificarRrhh(
    empresaId: number,
    datos: DatosAviso,
    plantilla: 'permiso_pendiente_rrhh' | 'permiso_en_curso' | 'permiso_hoja_firmada' = 'permiso_pendiente_rrhh',
  ): Promise<number[]> {
    const rrhh = await this.prisma.client.usuario.findMany({
      where: { empresaId, rol: await this.rolDeRrhh(empresaId), activo: true },
      select: { id: true },
    });
    await this.prisma.client.notificacionOutbox.createMany({
      data: rrhh.map((r) => ({
        empresaId,
        canal: 'inapp' as const,
        usuarioId: r.id,
        destinatario: String(r.id),
        plantilla,
        payload: datos,
        estado: 'enviado' as const,
        enviadoEn: new Date(),
      })),
    });
    return rrhh.map((r) => r.id);
  }

  /**
   * Un permiso aprobado se avisa al area de su cargo ("Avisar tambien a") y a
   * la lista fija de la empresa (ADR-099). Sin repetir a quien ya se entero.
   */
  private async avisarAprobado(permiso: PermisoDelAviso, yaSaben: number[]): Promise<void> {
    const ids = (await this.areas.avisadosDePermiso(permiso.empresaId, permiso.empleadoId)).filter((id) => !yaSaben.includes(id));
    if (ids.length === 0) return;
    await this.avisar(ids, permiso.empresaId, 'permiso_aviso', await this.datosDelAviso(permiso));
  }

  /**
   * Un permiso que ya valia deja de valer: lo cancelo quien lo pidio, o RRHH
   * no lo registro. Se enteran los que sabian que estaba aprobado (decision
   * del usuario, 2026-11-02): quien dio el visto bueno, a quienes les llego
   * "Permiso aprobado" (el area y la lista fija) y, si lo cancelo el
   * solicitante, RRHH y el jefe que lo aprobo. Sin `excluir` ni el solicitante.
   */
  private async avisarAnulado(
    permiso: {
      id: number;
      empresaId: number;
      tipo: string;
      fechaDesde: Date;
      fechaHasta: Date;
      solicitadoPorId: number;
      aprobadoJefePorId: number | null;
      vistoBuenoPorId: number | null;
      empleado: { nombre: string };
    },
    por: 'cancelado' | 'rrhh',
    excluir: number[],
  ): Promise<void> {
    const db = this.prisma.client;
    const [avisados, rrhh] = await Promise.all([
      db.notificacionOutbox.findMany({
        where: { empresaId: permiso.empresaId, plantilla: 'permiso_aviso', payload: { path: ['permisoId'], equals: permiso.id } },
        select: { usuarioId: true },
      }),
      por === 'cancelado'
        ? db.usuario.findMany({ where: { empresaId: permiso.empresaId, rol: await this.rolDeRrhh(permiso.empresaId), activo: true }, select: { id: true } })
        : [],
    ]);
    const ids = [
      ...rrhh.map((x) => x.id),
      ...(por === 'cancelado' && permiso.aprobadoJefePorId ? [permiso.aprobadoJefePorId] : []),
      ...(permiso.vistoBuenoPorId ? [permiso.vistoBuenoPorId] : []),
      ...avisados.map((a) => a.usuarioId),
    ].filter((id): id is number => id !== null && id !== permiso.solicitadoPorId && !excluir.includes(id));
    await this.avisar([...new Set(ids)], permiso.empresaId, 'permiso_anulado', {
      permisoId: permiso.id,
      tipo: permiso.tipo,
      de: permiso.empleado.nombre,
      desde: iso(permiso.fechaDesde),
      hasta: iso(permiso.fechaHasta),
      por,
    });
  }

  private async notificarSolicitante(
    usuarioId: number,
    permisoId: number,
    plantilla: string,
    tipo: string,
  ): Promise<void> {
    const usuario = await this.prisma.client.usuario.findUnique({ where: { id: usuarioId } });
    if (!usuario) return;
    await this.prisma.client.notificacionOutbox.create({
      data: {
        empresaId: usuario.empresaId,
        canal: 'inapp',
        usuarioId,
        destinatario: String(usuarioId),
        plantilla,
        payload: { permisoId, tipo },
        estado: 'enviado',
        enviadoEn: new Date(),
      },
    });
  }

  /**
   * RRHH corrige una solicitud ya enviada (tipicamente el tipo: con goce vs a
   * cuenta de vacacion). No cambia el estado ni reinicia el tramite: solo
   * arregla el dato y deja constancia de quien, cuando y por que.
   */
  async corregir(u: UsuarioSesion, id: number, input: CorreccionInput) {
    if (!tiene(u, 'permisos.gestionar')) {
      throw new ForbiddenException('Solo RR.HH. puede corregir una solicitud');
    }
    const permiso = await this.obtener(u, id);
    if (permiso.estado === 'cancelado' || permiso.estado === 'rechazado') {
      throw new BadRequestException(
        `Un permiso ${permiso.estado} no se corrige: hay que pedir uno nuevo`,
      );
    }

    const desde = input.fechaDesde ?? iso(permiso.fechaDesde);
    const hasta = input.fechaHasta ?? iso(permiso.fechaHasta);
    if (desde > hasta) throw new BadRequestException('El rango de fechas es invalido');

    // Solo se guarda lo que de verdad cambia: asi la hoja impresa no se llena
    // de correcciones que no corrigieron nada.
    const antes: Record<string, unknown> = {};
    const despues: Record<string, unknown> = {};
    const anotar = (campo: string, viejo: unknown, nuevo: unknown) => {
      if (nuevo === undefined || nuevo === viejo) return;
      antes[campo] = viejo;
      despues[campo] = nuevo;
    };
    // Lo que dura (ADR-096): si se toca, llega entero; si no, se revisa igual
    // con el tipo y las fechas nuevas (un permiso por horas recalcula sus minutos).
    const tocaDuracion = input.medioDia !== undefined || input.mitad !== undefined || input.horaDesde !== undefined;
    const duracion = await this.duracion(
      u.empresaId,
      permiso.empleadoId,
      input.tipo ?? permiso.tipo,
      desde,
      hasta,
      tocaDuracion
        ? { medioDia: input.medioDia ?? input.mitad != null, mitad: input.mitad ?? null, horaDesde: input.horaDesde ?? null, horaHasta: input.horaHasta ?? null }
        : { medioDia: permiso.medioDia, mitad: permiso.mitad as Mitad | null, horaDesde: permiso.horaDesde, horaHasta: permiso.horaHasta },
      // Una vacacion de medio dia de antes de la regla se corrige en lo demas sin tocar lo que dura.
      !tocaDuracion && (input.tipo ?? permiso.tipo) === permiso.tipo,
    );
    if ((input.tipo ?? permiso.tipo) === 'cumpleanos' && (desde !== iso(permiso.fechaDesde) || input.tipo !== undefined)) {
      await this.exigirCumpleanos(u.empresaId, permiso.empleadoId, desde, false, permiso.id);
    }
    anotar('tipo', permiso.tipo, input.tipo);
    anotar('fechaDesde', iso(permiso.fechaDesde), input.fechaDesde);
    anotar('fechaHasta', iso(permiso.fechaHasta), input.fechaHasta);
    anotar('medioDia', permiso.medioDia, duracion.medioDia);
    anotar('mitad', permiso.mitad, duracion.mitad);
    anotar('horaDesde', permiso.horaDesde, duracion.horaDesde);
    anotar('horaHasta', permiso.horaHasta, duracion.horaHasta);
    anotar('minutos', permiso.minutos, duracion.minutos);
    anotar('motivo', permiso.motivo, input.motivo);
    if (Object.keys(despues).length === 0) {
      throw new BadRequestException('No hay ningun cambio que guardar');
    }

    // Pasar a vacacion o a cuenta de vacacion (o mover sus fechas) mira el saldo (ADR-063).
    const tipoFinal = input.tipo ?? permiso.tipo;
    if (TIPOS_QUE_DESCUENTAN.includes(tipoFinal) && (despues['tipo'] !== undefined || despues['fechaDesde'] !== undefined || despues['fechaHasta'] !== undefined || despues['medioDia'] !== undefined)) {
      const previa = await this.vacaciones.previa(u, {
        empleadoId: permiso.empleadoId,
        tipo: tipoFinal,
        desde,
        hasta,
        medioDia: duracion.medioDia,
        excluirId: id,
        sinAnticipacion: true,
      });
      if (previa.aplica && previa.bloqueos.length > 0) throw new BadRequestException(previa.bloqueos.join(' '));
    }

    // Mover fechas o cambiar lo que dura puede pisar otro permiso del mismo empleado
    // (solo la otra mitad del mismo dia puede ir con otro, 2026-11-20).
    if (despues['fechaDesde'] !== undefined || despues['fechaHasta'] !== undefined || despues['medioDia'] !== undefined || despues['mitad'] !== undefined || despues['horaDesde'] !== undefined) {
      await this.revisarMismoDia(u.empresaId, permiso.empleadoId, desde, hasta, duracion, false, id);
    }

    const r = await this.prisma.client.permiso.update({
      where: { id },
      data: {
        ...(input.tipo ? { tipo: input.tipo } : {}),
        ...(input.fechaDesde ? { fechaDesde: fecha(input.fechaDesde) } : {}),
        ...(input.fechaHasta ? { fechaHasta: fecha(input.fechaHasta) } : {}),
        ...duracion,
        ...(input.motivo ? { motivo: input.motivo } : {}),
      },
      include: INCLUIR,
    });

    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion: 'permiso.corregir',
        entidad: 'permiso',
        entidadId: String(id),
        antes: JSON.parse(JSON.stringify(antes)) as Prisma.InputJsonObject,
        despues: JSON.parse(JSON.stringify({ ...despues, razon: input.razon })) as Prisma.InputJsonObject,
      },
    });
    // Confirmado (ADR-100), la hoja que se imprime ya dice el tipo, las fechas y
    // lo que dura: si eso cambia, la que se firmo no sirve. Se descarta la
    // enviada y se le pide otra al solicitante (decision del usuario, 2026-11-02).
    const cambiaHoja =
      permiso.estado === 'aprobado_jefe' &&
      !!permiso.confirmadoEn &&
      ['tipo', 'fechaDesde', 'fechaHasta', 'medioDia', 'mitad', 'horaDesde', 'horaHasta', 'minutos'].some((c) => despues[c] !== undefined);
    if (cambiaHoja) {
      if (permiso.hojaFirmada) await this.prisma.client.permisoHoja.deleteMany({ where: { permisoId: id } });
      await this.auditar(u, id, 'permiso.hoja_de_nuevo', { hojaDescartada: permiso.hojaFirmada !== null });
      await this.notificarSolicitante(permiso.solicitadoPorId, id, 'permiso_hoja_de_nuevo', r.tipo);
      return this.prisma.client.permiso.findUniqueOrThrow({ where: { id }, include: INCLUIR });
    }
    // El solicitante tiene que enterarse de que le cambiaron su pedido.
    await this.notificarSolicitante(permiso.solicitadoPorId, id, 'permiso_avanza', r.tipo);
    return r;
  }

  /**
   * RR.HH. elimina una solicitud que no debia existir (2026-12-09), por ejemplo una
   * vacacion registrada antes del ingreso de la persona. Pasa a cancelada: sale del
   * saldo, de la asistencia y del ERP (el envio de permisos anula su licencia en la
   * vuelta siguiente). Queda en auditoria quien, cuando y por que, y una colectiva del
   * ERP no se le vuelve a crear a esa persona (ErpColectivasService).
   */
  async eliminar(u: UsuarioSesion, id: number, razon: string) {
    if (!tiene(u, 'permisos.gestionar')) {
      throw new ForbiddenException('Solo RR.HH. puede eliminar una solicitud');
    }
    const permiso = await this.obtener(u, id);
    if (permiso.estado === 'cancelado' || permiso.estado === 'rechazado') {
      throw new BadRequestException(`Ya está ${permiso.estado === 'cancelado' ? 'cancelada' : 'rechazada'}: no cuenta en ningún lado`);
    }
    const db = this.prisma.client;
    await db.$transaction(async (tx) => {
      // Solo si nadie la cerro en ese momento.
      const hecho = await tx.permiso.updateMany({
        where: { id, estado: { in: ['solicitado', 'aprobado_jefe', 'aprobado'] } },
        data: { estado: 'cancelado' },
      });
      if (hecho.count === 0) throw new BadRequestException('La solicitud cambió mientras tanto: vuelve a cargarla');
      await tx.auditoria.create({
        data: {
          empresaId: u.empresaId,
          usuarioId: u.id,
          accion: 'permiso.eliminar',
          entidad: 'permiso',
          entidadId: String(id),
          antes: {
            estado: permiso.estado,
            tipo: permiso.tipo,
            fechaDesde: iso(permiso.fechaDesde),
            fechaHasta: iso(permiso.fechaHasta),
            documento: permiso.documento,
            colectivaId: permiso.colectivaId,
          },
          despues: { razon },
        },
      });
    });
    return db.permiso.findUniqueOrThrow({ where: { id }, include: INCLUIR });
  }

  private auditar(u: UsuarioSesion, permisoId: number, accion: string, detalle?: unknown) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'permiso',
        entidadId: String(permisoId),
        despues: detalle ? JSON.parse(JSON.stringify(detalle)) : undefined,
      },
    });
  }
}

function fecha(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

/** Las fechas de permiso son @db.Date en UTC: se comparan como texto. */
function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}
