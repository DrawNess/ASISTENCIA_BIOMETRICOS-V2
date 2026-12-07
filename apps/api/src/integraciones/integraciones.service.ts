import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import {
  cargoDelCanal,
  cargoDelCatalogo,
  catalogoDelOrganigrama,
  ciComoTexto,
  contactosDelCanal,
  fichasAAplicar,
  leerCanalPersonas,
  telefonoDelCanal,
  type CanalPersonas,
  type PersonaCanal,
  contactoHaciaErp,
  diferenciasContacto,
  ETIQUETAS_CONTACTO_ERP,
  horaParaErp,
  type CampoContactoErp,
  nombrePropio,
  separarNombre,
  sePuedeQuitarDeLaApp,
  sugerirVinculos,
} from '@asistencia/domain';
import { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { AreasService } from '../config/areas.service';
import { config } from '../config';
import {
  CAMPOS_SOLO_EN_EL_ERP,
  CLAVE_AJUSTE_ERP,
  erpConfigurado,
  ETIQUETAS_SOLO_ERP,
  leerAjusteErp,
  type AjusteErp,
} from './ajuste-erp';
import { ErpColaService, type TipoEnvio } from './erp-cola.service';
import { ErpMarcasService } from './erp-marcas.service';
import { ErpAsistenciaService } from './erp-asistencia.service';
import { ErpDiarioService } from './erp-diario.service';
import { ErpAjustesService } from './erp-ajustes.service';
import { ErpAsuetosService } from './erp-asuetos.service';
import { ErpColectivasService } from './erp-colectivas.service';
import { ErpPermisosService } from './erp-permisos.service';
import { ErpVacacionesService } from './erp-vacaciones.service';
import { ErpControlService } from './erp-control.service';
import { ErpnextCliente, type EmpleadoErpDto } from './erpnext.cliente';
import { sincronizarNombre } from '../fichas/nombre-formal';

/** Como salio la ultima actualizacion automatica (para la pantalla). */
const CLAVE_ULTIMA = 'integracion.erpnext.ultima';
const AUTOMATICO_CADA_MS = 15 * 60_000;
/** El horario sin dias de quien no marca, vigente tambien para los meses de atras (ADR-103). */
const HORARIO_SIN_MARCAS = 'Sin marcas';
const DESDE_SIN_MARCAS = new Date('2020-01-01T00:00:00Z');

/** Quien hace el cambio: una persona, o la actualizacion automatica (id null). */
interface Actor {
  empresaId: number;
  id: number | null;
}

/**
 * Campos de la ficha que manda el ERP y la app SI guarda, porque los usa
 * (ADR-047, ADR-055): el nombre, el nacimiento (cumpleanos), el correo
 * corporativo (la cuenta) y el ingreso (vacaciones). Quedan con candado
 * (`erp_vinculo.campos_erp`). El cargo tambien manda el ERP (ADR-052), pero va
 * aparte: se aplica como en el organigrama. El resto de la ficha del ERP
 * (CAMPOS_SOLO_EN_EL_ERP) no se trae.
 */
export const CAMPOS_DEL_ERP = [
  'nombres',
  'apellidoPaterno',
  'apellidoMaterno',
  'fechaNacimiento',
  'emailCorporativo',
  'fechaIngreso',
] as const;
type CampoErp = (typeof CAMPOS_DEL_ERP)[number];

/** Contacto: el telefono se edita en la app; del ERP solo se completa si en la ficha esta vacio. */
const CAMPOS_CONTACTO = ['telefono'] as const;
type CampoContacto = (typeof CAMPOS_CONTACTO)[number];

/**
 * Lo que manda el ERP solo cuando la app lee el canal de personas (2026-11-21):
 * el telefono y el carnet tambien se traen del ERP y quedan con candado.
 */
const CAMPOS_DEL_CANAL = ['telefono', 'ci'] as const;
type CampoCanal = (typeof CAMPOS_DEL_CANAL)[number];

/** Tope de la foto que se baja del ERP, como la que se sube en la app. */
const MAX_FOTO_ERP = 2 * 1024 * 1024;

const ETIQUETAS: Record<CampoErp | CampoContacto | CampoCanal | 'cargo' | 'area' | 'contacto' | 'baja' | 'foto', string> = {
  nombres: 'Nombres',
  apellidoPaterno: 'Apellido paterno',
  apellidoMaterno: 'Apellido materno',
  fechaNacimiento: 'Fecha de nacimiento',
  emailCorporativo: 'Correo corporativo',
  fechaIngreso: 'Fecha de ingreso',
  telefono: 'Telefono',
  ci: 'Carnet',
  foto: 'Foto',
  cargo: 'Cargo',
  area: 'Area (por el cargo)',
  contacto: 'Contacto de emergencia',
  baja: 'Baja',
};

/** Estados del ERP que son una baja. Suspendido no: se avisa, no se desactiva. */
const ESTADOS_DE_BAJA = new Set(['Left', 'Inactive']);

/** cargo_fuera: el cargo del ERP no esta en el organigrama; no se aplica hasta agregarlo en Cargos. */
/**
 * quitar: un dato que con la integracion vive solo en el ERP (ADR-055) y la app
 * todavia tiene: se borra de la app. Su valor nunca se muestra ni se audita.
 */
/**
 * cargo_conflicto: el puesto del organigrama y el cargo de la ficha del ERP no
 * coinciden; la app no cambia el cargo hasta que RR.HH. los alinee en el ERP
 * (paso 0 del 2026-11-21: esas fichas se deciden antes).
 */
export type ReglaCambio = 'erp' | 'si_vacio' | 'cargo_fuera' | 'cargo_conflicto' | 'baja' | 'quitar';

/** El organigrama, para ubicar el cargo del ERP: nombres del catalogo, area de cada cargo y nombres de las areas. */
interface Organigrama {
  catalogo: string[];
  areaDeCargo: Map<string, number | null>;
  areas: Map<number, string>;
}

export interface CambioFicha {
  campo: string;
  etiqueta: string;
  regla: ReglaCambio;
  actual: string | null;
  delErp: string | null;
}

/** Un dato de contacto de la app que el ERP no tiene igual: va al ERP (ADR-048). */
export interface ContactoAlErp {
  campo: string;
  etiqueta: string;
  enElErp: string | null;
  enLaApp: string;
}

type FichaActual = Prisma.EmpleadoFichaGetPayload<{ include: { contactos: true } }> | null;

/**
 * Integracion con ERPNext (ADR-047 y 048): configuracion, prueba de conexion,
 * emparejar fichas con empleados del ERP y traer sus datos, a mano o solo
 * cada 15 minutos. En el ERP solo se escribe el contacto, por la cola.
 */
@Injectable()
export class IntegracionesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ERPNext');
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private primera: ReturnType<typeof setTimeout> | null = null;
  /** Una actualizacion a la vez: la del boton y la automatica no se pisan. */
  private cadena: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly erp: ErpnextCliente,
    private readonly areas: AreasService,
    private readonly cola: ErpColaService,
    private readonly marcas: ErpMarcasService,
    private readonly asistencia: ErpAsistenciaService,
    private readonly diario: ErpDiarioService,
    private readonly permisosErp: ErpPermisosService,
    private readonly vacacionesErp: ErpVacacionesService,
    private readonly control: ErpControlService,
    private readonly ajustesErp: ErpAjustesService,
    private readonly asuetosErp: ErpAsuetosService,
    private readonly colectivasErp: ErpColectivasService,
    private readonly acceso: PermisosAccesoService,
  ) {}

  onModuleInit(): void {
    // Sin ERP en el servidor (modo independiente) no hay nada que actualizar.
    if (!erpConfigurado()) return;
    // Al arrancar se pone al dia (un minuto despues, sin demorar el inicio) y despues cada 15 minutos.
    this.primera = setTimeout(() => void this.actualizarSolo(), 60_000);
    this.temporizador = setInterval(() => void this.actualizarSolo(), AUTOMATICO_CADA_MS);
  }

  onModuleDestroy(): void {
    if (this.primera) clearTimeout(this.primera);
    if (this.temporizador) clearInterval(this.temporizador);
  }

  // ---------- configuracion ----------

  private ajuste(empresaId: number): Promise<AjusteErp> {
    return leerAjusteErp(this.prisma, empresaId);
  }

  /** La compania elegida en la pantalla, o la del servidor. */
  /** La ultima version del canal de personas de cada empresa: con ella el ERP responde «sin cambios». */
  private readonly canales = new Map<number, CanalPersonas>();

  /**
   * Las personas del ERP para traer sus datos: del canal de personas si el ERP
   * lo tiene (2026-11-21) y su casilla esta prendida (2026-11-27); si no, de Employee, como siempre.
   */
  private async personasErp(empresaId: number): Promise<{ lista: EmpleadoErpDto[]; canal: CanalPersonas | null }> {
    const compania = await this.compania(empresaId);
    // Apagada de fabrica: el 24/11 un deploy lo aplico solo en produccion (fotos, carnet, cargos y roles).
    if (!(await this.ajuste(empresaId)).canal) return { lista: await this.erp.empleados(compania), canal: null };
    let crudo = await this.erp.personas(this.canales.get(empresaId)?.version ?? null);
    if (crudo === null) return { lista: await this.erp.empleados(compania), canal: null };
    let leido = leerCanalPersonas(crudo);
    if (leido === 'sin_cambios' && !this.canales.has(empresaId)) {
      crudo = await this.erp.personas(null);
      leido = leerCanalPersonas(crudo ?? {});
    }
    const canal = leido === 'sin_cambios' ? this.canales.get(empresaId)! : leido;
    this.canales.set(empresaId, canal);
    const lista = canal.people.filter((p) => !p.company || p.company === compania).map((p) => this.dtoDelCanal(p));
    // Una compania que no calza deja la lista vacia: la app creeria que nadie esta en el ERP.
    if (!lista.length && canal.people.length) {
      throw new BadRequestException(`El canal de personas no tiene a nadie de «${compania}»: revisa la compañía en Configuración → Integraciones`);
    }
    return { lista, canal };
  }

  /** Una persona del canal con la forma de Employee, para que todo lo demas siga igual. */
  private dtoDelCanal(p: PersonaCanal): EmpleadoErpDto {
    return {
      name: p.employee,
      employee_name: p.name,
      first_name: p.first_name,
      middle_name: p.middle_name,
      last_name: p.last_name,
      status: p.status,
      company: p.company,
      designation: cargoDelCanal(p),
      date_of_joining: p.date_of_joining,
      relieving_date: p.relieving_date,
      date_of_birth: p.date_of_birth,
      company_email: p.emails?.company ?? null,
      cell_number: telefonoDelCanal(p),
      person_to_be_contacted: null,
      emergency_phone_number: null,
      relation: null,
      custom_gx_area: p.area,
      canal: p,
    };
  }

  private async compania(empresaId: number): Promise<string> {
    const c = (await this.ajuste(empresaId)).compania || config.erp.compania;
    if (!c) throw new BadRequestException('Elige primero la compañía del ERP');
    return c;
  }

  async estado(empresaId: number) {
    const [a, ultima] = await Promise.all([
      this.ajuste(empresaId),
      this.prisma.client.ajuste.findUnique({ where: { empresaId_clave: { empresaId, clave: CLAVE_ULTIMA } } }),
    ]);
    return {
      configurado: this.erp.configurado,
      host: this.erp.host,
      activa: a.activa && this.erp.configurado,
      compania: a.compania || config.erp.compania || null,
      companiaDelServidor: config.erp.compania || null,
      automatico: a.automatico,
      marcas: a.marcas,
      asistencia: a.asistencia,
      permisos: a.permisos,
      vacaciones: a.vacaciones,
      adelantos: a.adelantos,
      diario: a.diario,
      ajustes: a.ajustes,
      canal: a.canal,
      ultimaAutomatica: (ultima?.valor ?? null) as
        | { cuando: string; ok: boolean; fichasCambiadas?: number; bajas?: number; error?: string }
        | null,
    };
  }

  async guardar(
    u: UsuarioSesion,
    input: {
      activa?: boolean;
      compania?: string | null;
      automatico?: boolean;
      marcas?: boolean;
      asistencia?: boolean;
      permisos?: boolean;
      vacaciones?: boolean;
      adelantos?: boolean;
      diario?: boolean;
      ajustes?: boolean;
      canal?: boolean;
    },
  ) {
    const previo = await this.ajuste(u.empresaId);
    const nuevo: AjusteErp = {
      activa: input.activa ?? previo.activa,
      compania: input.compania === undefined ? previo.compania : input.compania?.trim() || null,
      automatico: input.automatico ?? previo.automatico,
      marcas: input.marcas ?? previo.marcas,
      asistencia: input.asistencia ?? previo.asistencia,
      permisos: input.permisos ?? previo.permisos,
      vacaciones: input.vacaciones ?? previo.vacaciones,
      adelantos: input.adelantos ?? previo.adelantos,
      // El control diario ya no se manda: el ERP lo lee de la app con su llave (2026-11-17).
      diario: false,
      ajustes: input.ajustes ?? previo.ajustes,
      canal: input.canal ?? previo.canal,
    };
    if (input.diario === true) {
      throw new BadRequestException(
        'El control diario ya no se manda: el ERP lo lee directamente de la app con su llave (RR.HH. → Asistencia → Control diario)',
      );
    }
    if (nuevo.activa && !this.erp.configurado) {
      throw new BadRequestException('Falta la direccion o la clave del ERP en el servidor');
    }
    if (nuevo.activa && !(nuevo.compania || config.erp.compania)) {
      throw new BadRequestException('Elige la compañía del ERP antes de prender la integración');
    }
    // Con la integracion prendida, la compania se comprueba en el ERP al elegirla o al prender: un nombre que el
    // ERP no tiene deja a todos "fuera del ERP" (2026-10-21, "GEMMATEX (Demo)" ya renombrada a "GEMMATEX").
    const compania = nuevo.compania || config.erp.compania;
    if (nuevo.activa && (!previo.activa || compania !== (previo.compania || config.erp.compania))) {
      const hay = await this.erp.companias();
      if (!hay.includes(compania)) {
        throw new BadRequestException(`La compañía «${compania}» no existe en el ERP. Hay: ${hay.join(', ') || 'ninguna'}`);
      }
    }
    // Al apagar los ajustes (o toda la integracion) los permisos vuelven a la app: quien podia marcar afuera lo conserva (ADR-119).
    if (previo.activa && previo.ajustes && !(nuevo.activa && nuevo.ajustes)) await this.acceso.conservarFueraAlVolver(u.empresaId);
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: CLAVE_AJUSTE_ERP } },
      create: { empresaId: u.empresaId, clave: CLAVE_AJUSTE_ERP, valor: { ...nuevo } },
      update: { valor: { ...nuevo } },
    });
    await this.auditar(u, 'integracion.configurar', 'ajuste', CLAVE_AJUSTE_ERP, previo, nuevo);
    if (nuevo.activa && nuevo.marcas) void this.marcas.tick();
    if (nuevo.activa && nuevo.asistencia) void this.asistencia.tick();
    if (nuevo.activa && nuevo.diario) void this.diario.tick();
    if (nuevo.activa && nuevo.permisos) void this.permisosErp.tick();
    if (nuevo.activa && nuevo.vacaciones) void this.vacacionesErp.tick();
    // Al prender los ajustes del ERP se traen ya: sin copia la app seguiria con sus tablas.
    if (nuevo.activa && nuevo.ajustes && !(previo.activa && previo.ajustes)) await this.ajustesErp.traer(u.empresaId);
    // Los asuetos (ADR-123) se leen con la integracion prendida, sin depender de los ajustes.
    if (nuevo.activa && !previo.activa) {
      await this.asuetosErp.traer(u.empresaId);
      await this.colectivasErp.traer(u.empresaId);
    }
    return this.estado(u.empresaId);
  }

  /** Prueba de conexion: quien soy en el ERP, que companias hay y cuantos empleados veo. */
  async probar(u: UsuarioSesion) {
    const [usuario, companias] = await Promise.all([this.erp.usuarioConectado(), this.erp.companias()]);
    const compania = (await this.ajuste(u.empresaId)).compania || config.erp.compania || null;
    let empleados: number | null = null;
    let activos: number | null = null;
    if (compania && companias.includes(compania)) {
      const lista = await this.erp.empleados(compania);
      empleados = lista.length;
      activos = lista.filter((e) => e.status === 'Active').length;
    }
    return { usuario, companias, compania, companiaExiste: !!compania && companias.includes(compania), empleados, activos };
  }

  // ---------- emparejar personas ----------

  private nombreErp(e: EmpleadoErpDto): string {
    return (e.employee_name || [e.first_name, e.middle_name, e.last_name].filter(Boolean).join(' ') || e.name).trim();
  }

  /**
   * Las fichas de la app con su vinculo y la sugerencia del ERP, mas los
   * empleados del ERP (para elegir a mano y ver los que no tienen ficha).
   */
  async personas(u: UsuarioSesion) {
    const compania = await this.compania(u.empresaId);
    const [erp, fichas, marcas, enErp] = await Promise.all([
      this.erp.empleados(compania),
      this.prisma.client.empleado.findMany({
        where: { empresaId: u.empresaId, unidoAId: null },
        select: {
          id: true,
          pin: true,
          nombre: true,
          activo: true,
          sucursal: { select: { codigo: true } },
          ficha: { select: { cargo: true } },
          erpVinculo: {
            select: { erpEmpleado: true, erpNombre: true, confirmado: true, datosTraidos: true, confirmadoPorId: true },
          },
        },
        orderBy: [{ activo: 'desc' }, { sucursalId: 'asc' }, { nombre: 'asc' }],
      }),
      this.prisma.client.marcacion.groupBy({
        by: ['empleadoId'],
        where: { empresaId: u.empresaId, empleadoId: { not: null } },
        _count: { _all: true },
      }),
      this.marcas.enviadasPorFicha(u.empresaId),
    ]);
    const cuantas = new Map(marcas.map((m) => [m.empleadoId, m._count._all]));
    const porId = new Map(erp.map((e) => [e.name, e]));
    const sugerencias = new Map(
      sugerirVinculos(
        fichas.map((f) => ({ empleadoId: f.id, nombre: f.nombre })),
        erp.map((e) => ({ id: e.name, nombre: this.nombreErp(e) })),
      ).map((s) => [s.empleadoId, s]),
    );
    const resumenErp = (id: string) => {
      const e = porId.get(id);
      return e
        ? { id, nombre: this.nombreErp(e), cargo: e.designation, area: e.custom_gx_area, estado: e.status }
        : { id, nombre: id, cargo: null, area: null, estado: null };
    };

    const filas = fichas.map((f) => {
      const s = sugerencias.get(f.id);
      const v = f.erpVinculo;
      return {
        empleadoId: f.id,
        sucursal: f.sucursal.codigo,
        pin: f.pin,
        nombre: f.nombre,
        activo: f.activo,
        cargo: f.ficha?.cargo ?? null,
        marcas: cuantas.get(f.id) ?? 0,
        /** Cuantas de sus marcas ya estan en el ERP (fase 2): al cambiar el vinculo, se mueven. */
        marcasEnErp: enErp.get(f.id) ?? 0,
        vinculo: v
          ? v.erpEmpleado
            ? { estado: 'vinculada' as const, erp: resumenErp(v.erpEmpleado), confirmado: v.confirmado, datosTraidos: v.datosTraidos }
            : { estado: 'ignorada' as const, erp: null, confirmado: v.confirmado, datosTraidos: null }
          : null,
        sugerencia: s
          ? {
              estado: s.estado,
              sugerido: s.sugerido ? resumenErp(s.sugerido) : null,
              porDescarte: s.porDescarte,
              candidatos: s.candidatos.slice(0, 4).map((c) => ({ ...resumenErp(c.id), puntaje: c.puntaje })),
            }
          : null,
      };
    });

    const vinculados = new Map<string, number>();
    for (const f of filas) {
      if (f.vinculo?.estado === 'vinculada' && f.vinculo.erp) {
        vinculados.set(f.vinculo.erp.id, (vinculados.get(f.vinculo.erp.id) ?? 0) + 1);
      }
    }
    const sinVincular = filas.filter((f) => !f.vinculo);
    return {
      compania,
      resumen: {
        fichas: filas.length,
        activas: filas.filter((f) => f.activo).length,
        vinculadas: filas.filter((f) => f.vinculo?.estado === 'vinculada').length,
        ignoradas: filas.filter((f) => f.vinculo?.estado === 'ignorada').length,
        sugeridas: sinVincular.filter((f) => f.sugerencia?.estado === 'unica').length,
        dudosas: sinVincular.filter((f) => f.sugerencia?.estado === 'dudosa').length,
        sinPareja: sinVincular.filter((f) => f.sugerencia?.estado === 'sin_pareja').length,
        erpActivos: erp.filter((e) => e.status === 'Active').length,
        erpSinFicha: erp.filter((e) => e.status === 'Active' && !vinculados.has(e.name)).length,
      },
      fichas: filas,
      erp: erp.map((e) => ({ ...resumenErp(e.name), fichas: vinculados.get(e.name) ?? 0 })),
    };
  }

  /**
   * El vínculo de una sola persona, para su página (ADR-139): a quién del ERP está vinculada, la
   * sugerencia y la lista para elegir, con quién más tiene cada uno.
   */
  async persona(u: UsuarioSesion, empleadoId: number) {
    const f = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: { id: true, nombre: true, erpVinculo: { select: { erpEmpleado: true, erpNombre: true, confirmado: true, datosTraidos: true } } },
    });
    if (!f) throw new NotFoundException('Ficha no encontrada');
    const compania = await this.compania(u.empresaId);
    const [erp, otros, enErp] = await Promise.all([
      this.erp.empleados(compania),
      this.prisma.client.erpVinculo.findMany({
        where: { empresaId: u.empresaId, erpEmpleado: { not: null }, empleadoId: { not: empleadoId }, empleado: { unidoAId: null } },
        select: { erpEmpleado: true, empleado: { select: { nombre: true, pin: true } } },
      }),
      this.marcas.enviadasPorFicha(u.empresaId),
    ]);
    const tomados = new Map<string, string[]>();
    for (const o of otros) {
      if (o.erpEmpleado) tomados.set(o.erpEmpleado, [...(tomados.get(o.erpEmpleado) ?? []), `${o.empleado.nombre} (ID ${o.empleado.pin})`]);
    }
    const opcion = (e: EmpleadoErpDto) => ({
      id: e.name,
      nombre: this.nombreErp(e),
      cargo: e.designation ?? null,
      estado: e.status ?? null,
      tambien: tomados.get(e.name) ?? [],
    });
    const [s] = sugerirVinculos([{ empleadoId: f.id, nombre: f.nombre }], erp.map((e) => ({ id: e.name, nombre: this.nombreErp(e) })));
    const sugerido = s?.sugerido ? erp.find((e) => e.name === s.sugerido) : undefined;
    const v = f.erpVinculo;
    const actual = v?.erpEmpleado ? erp.find((e) => e.name === v.erpEmpleado) : undefined;
    return {
      compania,
      /** Sus marcas que ya están en el ERP: al desvincular o cambiar, se borran de allá (o pasan a la otra persona). */
      marcasEnErp: enErp.get(empleadoId) ?? 0,
      vinculo: v
        ? v.erpEmpleado
          ? {
              estado: 'vinculada' as const,
              erp: actual ? opcion(actual) : { id: v.erpEmpleado, nombre: v.erpNombre ?? v.erpEmpleado, cargo: null, estado: null, tambien: tomados.get(v.erpEmpleado) ?? [] },
              confirmado: v.confirmado,
              datosTraidos: v.datosTraidos,
            }
          : { estado: 'ignorada' as const, erp: null, confirmado: v.confirmado, datosTraidos: null }
        : null,
      sugerido: sugerido ? opcion(sugerido) : null,
      opciones: erp.map(opcion).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    };
  }

  private async fichaDeLaEmpresa(u: UsuarioSesion, empleadoId: number) {
    const f = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: { id: true, erpVinculo: true },
    });
    if (!f) throw new NotFoundException('Ficha no encontrada');
    return f;
  }

  /**
   * Vincula una ficha a un empleado del ERP, o la marca como "no va al ERP"
   * (erpEmpleado null). Si cambia de persona, lo que se trajo de la otra deja
   * de estar bloqueado.
   */
  async vincular(u: UsuarioSesion, empleadoId: number, erpEmpleado: string | null) {
    const f = await this.fichaDeLaEmpresa(u, empleadoId);
    let erpNombre: string | null = null;
    if (erpEmpleado) {
      const e = (await this.erp.empleados(await this.compania(u.empresaId))).find((x) => x.name === erpEmpleado);
      if (!e) throw new BadRequestException('Ese empleado no existe en la compania del ERP');
      erpNombre = this.nombreErp(e);
    }
    const mismo = f.erpVinculo?.erpEmpleado === erpEmpleado;
    // Lo que la ficha tenia sin mandar era para la otra persona.
    if (!mismo) await this.cola.descartarPendientes(empleadoId);
    const datos = {
      erpEmpleado,
      erpNombre,
      confirmadoPorId: u.id,
      confirmado: new Date(),
      ...(mismo ? {} : { camposErp: [], datosTraidos: null }),
    };
    const v = await this.prisma.client.erpVinculo.upsert({
      where: { empleadoId },
      create: { empleadoId, empresaId: u.empresaId, ...datos },
      update: datos,
    });
    await this.auditar(
      u,
      erpEmpleado ? 'erp.vincular' : 'erp.ignorar',
      'empleado',
      String(empleadoId),
      f.erpVinculo ? { erpEmpleado: f.erpVinculo.erpEmpleado } : null,
      { erpEmpleado, erpNombre },
    );
    return v;
  }

  /**
   * Ficha para quien esta en el ERP y no marca en ningun equipo (ADR-103): el
   * receptor solo crea las del biometrico. Lleva un PIN propio, que no choca con
   * los de los equipos, y un horario sin dias, para que no cuente como falta en
   * reportes ni planilla. El ERP le trae sus datos y su cargo.
   */
  async crearFicha(u: UsuarioSesion, erpEmpleado: string, sede: string) {
    const db = this.prisma.client;
    const sucursal = await db.sucursal.findFirst({ where: { empresaId: u.empresaId, codigo: sede }, select: { id: true } });
    if (!sucursal) throw new BadRequestException('Esa sede no existe');
    const e = (await this.erp.empleados(await this.compania(u.empresaId))).find((x) => x.name === erpEmpleado);
    if (!e) throw new BadRequestException('Ese empleado no existe en la compania del ERP');
    const ya = await db.erpVinculo.findFirst({
      where: { empresaId: u.empresaId, erpEmpleado },
      select: { empleado: { select: { nombre: true } } },
    });
    if (ya) throw new BadRequestException(`Esa persona del ERP ya tiene ficha: ${ya.empleado.nombre}`);
    const horario =
      (await db.horarioSemanal.findFirst({ where: { empresaId: u.empresaId, nombre: HORARIO_SIN_MARCAS }, select: { id: true } })) ??
      (await db.horarioSemanal.create({ data: { empresaId: u.empresaId, nombre: HORARIO_SIN_MARCAS }, select: { id: true } }));
    const creado = await db.empleado.create({
      data: {
        empresaId: u.empresaId,
        sucursalId: sucursal.id,
        pin: `ERP-${erpEmpleado.split('-').pop()}`,
        nombre: nombrePropio(this.nombreErp(e)),
        horarios: { create: { desde: DESDE_SIN_MARCAS, horarioId: horario.id } },
      },
      select: { id: true, pin: true, nombre: true },
    });
    await this.auditar(u, 'empleado.crear', 'empleado', String(creado.id), null, { ...creado, erpEmpleado, origen: 'sin marcas' });
    await this.vincular(u, creado.id, erpEmpleado);
    await this.aplicar(u, [creado.id]);
    return creado;
  }

  async desvincular(u: UsuarioSesion, empleadoId: number) {
    const f = await this.fichaDeLaEmpresa(u, empleadoId);
    if (!f.erpVinculo) return { ok: true };
    await this.prisma.client.erpVinculo.delete({ where: { empleadoId } });
    await this.cola.descartarPendientes(empleadoId);
    await this.auditar(u, 'erp.desvincular', 'empleado', String(empleadoId), { erpEmpleado: f.erpVinculo.erpEmpleado }, null);
    return { ok: true };
  }

  /** Confirma de una vez las sugerencias unicas de las fichas sin vinculo (todas, o las indicadas). */
  async confirmarSugeridas(u: UsuarioSesion, empleadoIds?: number[]) {
    const p = await this.personas(u);
    const filtro = empleadoIds ? new Set(empleadoIds) : null;
    const aConfirmar = p.fichas.filter(
      (f) => !f.vinculo && f.sugerencia?.estado === 'unica' && f.sugerencia.sugerido && (!filtro || filtro.has(f.empleadoId)),
    );
    for (const f of aConfirmar) {
      await this.prisma.client.erpVinculo.create({
        data: {
          empleadoId: f.empleadoId,
          empresaId: u.empresaId,
          erpEmpleado: f.sugerencia!.sugerido!.id,
          erpNombre: f.sugerencia!.sugerido!.nombre,
          confirmadoPorId: u.id,
        },
      });
    }
    if (aConfirmar.length) {
      await this.auditar(u, 'erp.vincular_sugeridas', 'erp_vinculo', null, null, {
        fichas: aConfirmar.map((f) => ({ empleadoId: f.empleadoId, erpEmpleado: f.sugerencia!.sugerido!.id })),
      });
    }
    return { confirmadas: aConfirmar.length };
  }

  // ---------- datos de la persona desde el ERP ----------

  /** Lo que el ERP dice de cada campo, ya en el formato de la ficha. */
  private valoresDelErp(e: EmpleadoErpDto) {
    const completo = e.last_name
      ? [e.first_name, e.middle_name, e.last_name].filter(Boolean).join(' ')
      : (e.first_name || e.employee_name || '');
    const sep = separarNombre(completo);
    const texto = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
    const erp: Record<CampoErp, string | number | null> = {
      nombres: sep.nombres,
      apellidoPaterno: sep.apellidoPaterno,
      apellidoMaterno: sep.apellidoMaterno,
      fechaNacimiento: texto(e.date_of_birth),
      emailCorporativo: texto(e.company_email)?.toLowerCase() ?? null,
      fechaIngreso: texto(e.date_of_joining),
    };
    const contacto: Record<CampoContacto, string | null> = {
      telefono: texto(e.cell_number),
    };
    const canal: Record<CampoCanal, string | null> | null = e.canal
      ? { telefono: telefonoDelCanal(e.canal), ci: ciComoTexto(e.canal.ci) }
      : null;
    return { erp, contacto, canal, cargo: texto(e.designation), baja: !!e.status && ESTADOS_DE_BAJA.has(e.status) };
  }

  private actual(ficha: FichaActual, campo: CampoErp | CampoContacto | CampoCanal): string | null {
    if (!ficha) return null;
    const v = (ficha as Record<string, unknown>)[campo];
    if (v === null || v === undefined || v === '') return null;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (Prisma.Decimal.isDecimal(v)) return String(Number(v));
    return String(v);
  }

  private async organigrama(empresaId: number): Promise<Organigrama> {
    const [cargos, areas] = await Promise.all([
      this.areas.cargos(empresaId),
      this.prisma.client.area.findMany({ where: { empresaId }, select: { id: true, nombre: true } }),
    ]);
    return {
      catalogo: cargos.map((c) => c.nombre),
      areaDeCargo: new Map(cargos.map((c) => [c.nombre, c.areaId ?? null])),
      areas: new Map(areas.map((a) => [a.id, a.nombre])),
    };
  }

  private cambiosDe(
    e: EmpleadoErpDto,
    ficha: FichaActual,
    empleadoActivo: boolean,
    org: Organigrama,
    areaActual: number | null,
    enErp: ReadonlySet<string> = new Set(),
    fotoSha: string | null = null,
  ): { cambios: CambioFicha[]; camposErp: string[]; cargo: string | null } {
    const v = this.valoresDelErp(e);
    const cambios: CambioFicha[] = [];
    const camposErp: string[] = [];
    for (const campo of CAMPOS_DEL_ERP) {
      const delErp = v.erp[campo];
      if (delErp === null || delErp === '') continue;
      camposErp.push(campo);
      const erpTexto = String(delErp);
      const actual = this.actual(ficha, campo);
      if (actual !== erpTexto) {
        cambios.push({ campo, etiqueta: ETIQUETAS[campo], regla: 'erp', actual, delErp: erpTexto });
      }
    }
    // Con el canal de personas el telefono y el carnet tambien manda el ERP. Si
    // el ERP no los tiene, la app conserva lo suyo (no se borra nada).
    if (v.canal) {
      for (const campo of CAMPOS_DEL_CANAL) {
        const delErp = v.canal[campo];
        if (!delErp) continue;
        camposErp.push(campo);
        const actual = this.actual(ficha, campo);
        if (actual !== delErp) cambios.push({ campo, etiqueta: ETIQUETAS[campo], regla: 'erp', actual, delErp });
      }
    }
    for (const campo of v.canal ? [] : CAMPOS_CONTACTO) {
      const delErp = v.contacto[campo];
      if (delErp && !this.actual(ficha, campo)) {
        cambios.push({ campo, etiqueta: ETIQUETAS[campo], regla: 'si_vacio', actual: null, delErp });
      }
    }
    // Lo que vive solo en el ERP no se queda en la app: se borra la copia, sin mostrar su valor.
    // Solo si el ERP ya lo tiene; si no, se perderia.
    for (const campo of CAMPOS_SOLO_EN_EL_ERP) {
      // El carnet, con el canal, se trae del ERP: no se borra.
      if (v.canal && (CAMPOS_DEL_CANAL as readonly string[]).includes(campo)) continue;
      const valor = ficha ? (ficha as Record<string, unknown>)[campo] : null;
      if (valor !== null && valor !== undefined && valor !== '' && sePuedeQuitarDeLaApp(campo, enErp)) {
        cambios.push({ campo, etiqueta: ETIQUETAS_SOLO_ERP[campo], regla: 'quitar', actual: 'Cargado en la app', delErp: 'Queda solo en el ERP' });
      }
    }
    if (e.canal) {
      // Los contactos de emergencia viven en el ERP: la app copia los suyos tal
      // cual. Si el ERP no tiene ninguno, la app conserva los que tenga.
      const delErp = contactosDelCanal(e.canal);
      if (delErp.length) {
        camposErp.push('contactos');
        const resumen = (l: Array<{ nombre: string; parentesco: string | null; telefono: string | null; telefonoAlt?: string | null }>) =>
          l.map((c) => [c.nombre, c.parentesco, c.telefono, c.telefonoAlt].filter(Boolean).join(' · ')).join(' | ') || null;
        const enApp = [...(ficha?.contactos ?? [])].sort((a, b) => a.orden - b.orden);
        const actual = resumen(enApp);
        const nuevo = resumen(delErp);
        if (actual !== nuevo) cambios.push({ campo: 'contacto', etiqueta: ETIQUETAS.contacto, regla: 'erp', actual, delErp: nuevo });
      }
      if (e.canal.photo) {
        camposErp.push('foto');
        if (e.canal.photo.sha256 !== fotoSha) {
          cambios.push({ campo: 'foto', etiqueta: ETIQUETAS.foto, regla: 'erp', actual: fotoSha ? 'Otra foto' : null, delErp: 'La foto del ERP' });
        }
      }
    } else if (e.person_to_be_contacted?.trim() && !(ficha?.contactos.length)) {
      const partes = [nombrePropio(e.person_to_be_contacted), e.relation?.trim(), e.emergency_phone_number?.trim()].filter(Boolean);
      cambios.push({ campo: 'contacto', etiqueta: ETIQUETAS.contacto, regla: 'si_vacio', actual: null, delErp: partes.join(' · ') });
    }
    // El cargo del ERP es el real (ADR-052): con el nombre del catalogo, y con el area que le toca.
    let cargo: string | null = null;
    const conflicto = this.cargoEnConflicto(e);
    if (conflicto) {
      if (conflicto.puesto !== (ficha?.cargo ?? null)) {
        cambios.push({
          campo: 'cargo',
          etiqueta: ETIQUETAS.cargo,
          regla: 'cargo_conflicto',
          actual: ficha?.cargo ?? null,
          delErp: `${conflicto.puesto} (organigrama) · ${conflicto.ficha} (ficha del ERP)`,
        });
      }
    } else if (v.cargo) {
      cargo = cargoDelCatalogo(v.cargo, org.catalogo);
      if (cargo) {
        camposErp.push('cargo');
        if (cargo !== (ficha?.cargo ?? null)) {
          cambios.push({ campo: 'cargo', etiqueta: ETIQUETAS.cargo, regla: 'erp', actual: ficha?.cargo ?? null, delErp: cargo });
        }
        const nuevaArea = org.areaDeCargo.get(cargo) ?? null;
        if (nuevaArea !== null && nuevaArea !== areaActual) {
          cambios.push({
            campo: 'area',
            etiqueta: ETIQUETAS.area,
            regla: 'erp',
            actual: areaActual !== null ? (org.areas.get(areaActual) ?? null) : null,
            delErp: org.areas.get(nuevaArea) ?? null,
          });
        }
      } else if (v.cargo !== (ficha?.cargo ?? null)) {
        cambios.push({ campo: 'cargo', etiqueta: ETIQUETAS.cargo, regla: 'cargo_fuera', actual: ficha?.cargo ?? null, delErp: v.cargo });
      }
    }
    if (v.baja && empleadoActivo) {
      cambios.push({ campo: 'baja', etiqueta: ETIQUETAS.baja, regla: 'baja', actual: 'Activo', delErp: `${e.status}${e.relieving_date ? ` desde ${e.relieving_date}` : ''}` });
    }
    return { cambios, camposErp, cargo };
  }

  /** El puesto y el cargo de la ficha del ERP, si no coinciden (sin mayusculas ni tildes). */
  private cargoEnConflicto(e: EmpleadoErpDto): { puesto: string; ficha: string } | null {
    const puesto = e.canal?.position_title_base;
    const ficha = e.canal?.designation;
    if (!puesto || !ficha) return null;
    const clave = (x: string) => x.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    return clave(puesto) === clave(ficha) ? null : { puesto, ficha };
  }

  /** El contacto de la ficha que el ERP no tiene igual: es lo que iria al ERP (ADR-048). */
  private contactoAlErp(e: EmpleadoErpDto, ficha: FichaActual): ContactoAlErp[] {
    // Con el canal de personas el contacto vive solo en el ERP: no se manda nada.
    if (!ficha || e.canal) return [];
    const principal = [...ficha.contactos].sort((a, b) => a.orden - b.orden)[0] ?? null;
    const dif = diferenciasContacto(contactoHaciaErp({ ...ficha, emergencia: principal }), e);
    return (Object.keys(dif) as CampoContactoErp[]).map((campo) => ({
      campo,
      etiqueta: ETIQUETAS_CONTACTO_ERP[campo],
      enElErp: e[campo] ?? null,
      enLaApp: dif[campo]!,
    }));
  }

  private async vinculadas(u: Actor, empleadoIds?: number[]) {
    return this.prisma.client.erpVinculo.findMany({
      where: {
        empresaId: u.empresaId,
        erpEmpleado: { not: null },
        ...(empleadoIds ? { empleadoId: { in: empleadoIds } } : {}),
      },
      include: {
        empleado: {
          select: {
            id: true,
            pin: true,
            nombre: true,
            activo: true,
            areaId: true,
            sucursal: { select: { codigo: true } },
            ficha: { include: { contactos: true } },
          },
        },
      },
      orderBy: { empleadoId: 'asc' },
    });
  }

  /**
   * Que datos sensibles tiene el ERP de las personas cuya ficha todavia los
   * tiene en la app: un solo pedido, y solo si hay alguna.
   */
  private sensiblesEnErp(
    vinculos: Array<{ erpEmpleado: string | null; empleado: { ficha: FichaActual } }>,
    porId: Map<string, EmpleadoErpDto>,
  ): Promise<Map<string, Set<string>>> {
    const conCopia = vinculos.filter(
      (v) =>
        porId.has(v.erpEmpleado!) &&
        CAMPOS_SOLO_EN_EL_ERP.some((c) => {
          const x = v.empleado.ficha ? (v.empleado.ficha as Record<string, unknown>)[c] : null;
          return x !== null && x !== undefined && x !== '';
        }),
    );
    return this.erp.sensiblesEnErp([...new Set(conCopia.map((v) => v.erpEmpleado!))]);
  }

  /** Vista previa: que cambiaria en cada ficha vinculada si se traen los datos del ERP. */
  async vistaPrevia(u: UsuarioSesion) {
    const [{ lista: erp }, vinculos, org] = await Promise.all([
      this.personasErp(u.empresaId),
      this.vinculadas(u),
      this.organigrama(u.empresaId),
    ]);
    const porId = new Map(erp.map((e) => [e.name, e]));
    const enErp = await this.sensiblesEnErp(vinculos, porId);
    // Fichas dobles: los datos van solo a la activa.
    const aplicables = new Set(fichasAAplicar(vinculos).map((v) => v.empleadoId));
    const fichas = vinculos.map((v) => {
      const e = porId.get(v.erpEmpleado!);
      const { cambios } = e && aplicables.has(v.empleadoId)
        ? this.cambiosDe(e, v.empleado.ficha, v.empleado.activo, org, v.empleado.areaId, enErp.get(v.erpEmpleado!), v.fotoSha)
        : { cambios: [] };
      const alErp = e ? this.contactoAlErp(e, v.empleado.ficha) : [];
      return {
        empleadoId: v.empleadoId,
        sucursal: v.empleado.sucursal.codigo,
        pin: v.empleado.pin,
        nombre: v.empleado.nombre,
        activo: v.empleado.activo,
        erp: { id: v.erpEmpleado, nombre: e ? this.nombreErp(e) : v.erpNombre, existe: !!e },
        datosTraidos: v.datosTraidos,
        cambios,
        alErp,
      };
    });
    const todos = fichas.flatMap((f) => f.cambios);
    return {
      fichas,
      resumen: {
        vinculadas: fichas.length,
        conCambios: fichas.filter((f) => f.cambios.some((c) => c.regla !== 'cargo_fuera' && c.regla !== 'cargo_conflicto') || f.alErp.length > 0).length,
        contactosAlErp: fichas.filter((f) => f.alErp.length > 0).length,
        datos: todos.filter((c) => (c.regla === 'erp' || c.regla === 'si_vacio') && c.campo !== 'cargo' && c.campo !== 'area').length,
        /** Datos que son solo del ERP y la app todavia tiene: se borran de la app (ADR-055). */
        aQuitar: todos.filter((c) => c.regla === 'quitar').length,
        /** Cargos del ERP que cambian en la app (mueven el organigrama). */
        cargos: todos.filter((c) => c.campo === 'cargo' && c.regla === 'erp').length,
        /** Cargos del ERP que no estan en el catalogo del organigrama. */
        cargosFuera: todos.filter((c) => c.regla === 'cargo_fuera').length,
        /** Puesto del organigrama distinto del cargo de la ficha del ERP: no se aplica hasta alinearlos. */
        cargosEnConflicto: todos.filter((c) => c.regla === 'cargo_conflicto').length,
        bajas: todos.filter((c) => c.regla === 'baja').length,
        noEstanEnElErp: fichas.filter((f) => !f.erp.existe).length,
      },
    };
  }

  /**
   * Trae los datos del ERP a las fichas vinculadas (todas o las indicadas):
   * lo que manda el ERP se escribe y queda bloqueado; el contacto solo si
   * estaba vacio; la baja desactiva la ficha (nunca reactiva); el cargo se
   * aplica como en el organigrama (mueve el area) y al final se recalculan
   * los roles una vez (ADR-052). A mano, ademas, el contacto de
   * la app que el ERP no tiene igual se anota para mandarlo (ADR-048); la
   * automatica no, para no pisar lo que alguien cambie en el ERP.
   */
  aplicar(u: Actor, empleadoIds?: number[], opciones = { contactoAlErp: true }) {
    const tarea = this.cadena.then(() => this.aplicarAhora(u, empleadoIds, opciones));
    this.cadena = tarea.catch(() => undefined);
    return tarea;
  }

  private async aplicarAhora(u: Actor, empleadoIds: number[] | undefined, opciones: { contactoAlErp: boolean }) {
    const [{ lista: erp, canal }, todas] = await Promise.all([
      this.personasErp(u.empresaId),
      this.vinculadas(u, empleadoIds),
    ]);
    // Fase 2 (ADR-131): el catalogo de cargos se copia del organigrama del ERP
    // antes de ubicar el cargo de cada persona.
    const catalogo = canal
      ? await this.areas.catalogoDesdeErp(
          u.empresaId,
          catalogoDelOrganigrama(canal.positions, canal.links),
          canal.version,
          u.id,
          canal.links.some((l) => l.prior_approval),
        )
      : null;
    if (catalogo) {
      this.log.log(`Catalogo de cargos desde el ERP: ${catalogo.agregados.length} nuevos, ${catalogo.quitados.length} quitados, ${catalogo.cambiados.length} cambiados`);
    }
    const org = await this.organigrama(u.empresaId);
    // Fichas dobles: los datos van solo a la activa; la inactiva guarda el vinculo.
    const vinculos = fichasAAplicar(todas);
    const porId = new Map(erp.map((e) => [e.name, e]));
    const puestos = new Map((canal?.positions ?? []).map((p) => [p.id, p]));
    const enErp = await this.sensiblesEnErp(vinculos, porId);
    let fichasCambiadas = 0;
    let bajas = 0;
    let cargos = 0;
    let contactosAlErp = 0;
    let otrosCambiados = 0;
    for (const v of vinculos) {
      const e = porId.get(v.erpEmpleado!);
      if (!e) continue;
      const { cambios, camposErp, cargo } = this.cambiosDe(
        e,
        v.empleado.ficha,
        v.empleado.activo,
        org,
        v.empleado.areaId,
        enErp.get(v.erpEmpleado!),
        v.fotoSha,
      );
      const alErp = opciones.contactoAlErp ? this.contactoAlErp(e, v.empleado.ficha) : [];
      const valores = this.valoresDelErp(e);
      const datos: Prisma.EmpleadoFichaUncheckedUpdateInput = {};
      const antes: Record<string, string | null> = {};
      const quitados: string[] = [];
      for (const c of cambios) {
        // El cargo (y el area que trae) va aparte, como en el organigrama.
        if (c.campo === 'cargo' || c.campo === 'area' || c.campo === 'contacto' || c.campo === 'foto') continue;
        if (c.regla === 'erp') {
          const campo = c.campo as CampoErp | CampoCanal;
          // Del carnet queda que cambio, no su valor (ADR-055).
          antes[campo] = campo === 'ci' ? null : this.actual(v.empleado.ficha, campo);
          const val = campo in valores.erp ? valores.erp[campo as CampoErp] : valores.canal?.[campo as CampoCanal];
          (datos as Record<string, unknown>)[campo] =
            campo === 'fechaNacimiento' || campo === 'fechaIngreso' ? new Date(`${String(val)}T00:00:00Z`) : val;
        } else if (c.regla === 'quitar') {
          // Se borra sin guardar el valor en ningun lado (ni en la auditoria).
          (datos as Record<string, unknown>)[c.campo] = null;
          quitados.push(c.campo);
        } else if (c.regla === 'si_vacio' && c.campo !== 'contacto') {
          const campo = c.campo as CampoContacto;
          antes[campo] = null;
          (datos as Record<string, unknown>)[campo] = valores.contacto[campo];
        }
      }
      const traeContacto = cambios.some((c) => c.campo === 'contacto');
      const daDeBaja = cambios.some((c) => c.regla === 'baja');
      // La foto del ERP se baja antes de la transaccion (puede tardar).
      let foto: { datos: Buffer; mime: string; sha: string } | null = null;
      if (e.canal?.photo && cambios.some((c) => c.campo === 'foto')) {
        try {
          const datos = await this.erp.fotoPersona(e.name, MAX_FOTO_ERP);
          if (datos?.length) foto = { datos, mime: e.canal.photo.mime, sha: e.canal.photo.sha256 };
        } catch (err) {
          this.log.warn(`No se pudo bajar la foto de ${e.name}: ${(err as Error).message}`);
        }
      }
      const p = e.canal;
      // Sus otros cargos (fase 4), con el nombre del catalogo; los que no estan, no cuentan.
      const otros = p
        ? [...new Set(p.other_positions.map((o) => cargoDelCatalogo(o.position_title_base ?? o.designation, org.catalogo)).filter((c): c is string => !!c))]
        : null;
      // Quien da su conformidad despues del jefe (2026-11-27): las personas del ERP que la dan.
      const conformidad = p ? [...new Set(p.after_approval?.employees ?? [])].sort() : null;
      const cambiaConformidad = !!conformidad && conformidad.join('|') !== [...(v.conformidadDe ?? [])].sort().join('|');
      // Y si lleva visto bueno previo, persona por persona. El ERP manda null tambien cuando la
      // persona no tiene puesto o su puesto no es el de su cargo (aviso de ERP, 2026-11-27): ahi su
      // null no dice nada y manda el cargo de la app (null). Un ERP viejo no lo dice: queda como esta.
      const sinTildes = (x: string | null | undefined) => (x ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
      const cargoApp = cambios.some((c) => c.campo === 'cargo' && c.regla === 'erp') ? cargo : (v.empleado.ficha?.cargo ?? null);
      const puestoEsSuCargo = !!p?.position && !this.cargoEnConflicto(e) && !!cargoApp && sinTildes(cargoApp) === sinTildes(p.position_title_base);
      const vistoBuenoErp =
        p && p.prior_approval !== undefined ? (puestoEsSuCargo ? p.prior_approval !== null : null) : (v.vistoBuenoErp ?? null);
      const cambiaVistoBueno = vistoBuenoErp !== (v.vistoBuenoErp ?? null);
      const cambianOtros = (!!otros && otros.join('|') !== (v.otrosCargos ?? []).join('|')) || cambiaConformidad || cambiaVistoBueno;
      if (cambianOtros) otrosCambiados++;
      await this.prisma.client.$transaction(async (tx) => {
        if (Object.keys(datos).length) {
          await tx.empleadoFicha.upsert({
            where: { empleadoId: v.empleadoId },
            create: { ...(datos as Prisma.EmpleadoFichaUncheckedCreateInput), empleadoId: v.empleadoId, actualizadoPorId: u.id },
            update: { ...datos, actualizadoPorId: u.id },
          });
          // Nombres y apellidos del ERP: el empleado y su cuenta se llaman asi (ADR-088).
          await sincronizarNombre(tx, v.empleadoId);
        }
        if (traeContacto && p) {
          // Los del ERP reemplazan a los de la app, en su orden.
          await tx.empleadoFicha.upsert({ where: { empleadoId: v.empleadoId }, create: { empleadoId: v.empleadoId }, update: {} });
          await tx.contactoEmergencia.deleteMany({ where: { empleadoId: v.empleadoId } });
          await tx.contactoEmergencia.createMany({
            data: contactosDelCanal(p).map((c) => ({ ...c, empleadoId: v.empleadoId })),
          });
        } else if (traeContacto) {
          await tx.empleadoFicha.upsert({ where: { empleadoId: v.empleadoId }, create: { empleadoId: v.empleadoId }, update: {} });
          await tx.contactoEmergencia.create({
            data: {
              empleadoId: v.empleadoId,
              orden: 1,
              nombre: nombrePropio(e.person_to_be_contacted!),
              parentesco: e.relation?.trim() || null,
              telefono: e.emergency_phone_number?.trim() || null,
            },
          });
        }
        if (daDeBaja) {
          await tx.empleado.update({ where: { id: v.empleadoId }, data: { activo: false } });
        }
        if (otros) await tx.erpVinculo.update({ where: { empleadoId: v.empleadoId }, data: { otrosCargos: otros, conformidadDe: conformidad ?? [], vistoBuenoErp } });
        if (foto) {
          await tx.empleadoFoto.upsert({
            where: { empleadoId: v.empleadoId },
            create: { empleadoId: v.empleadoId, mime: foto.mime, datos: foto.datos },
            update: { mime: foto.mime, datos: foto.datos },
          });
          const fotoUrl = `/api/v1/empleados/${v.empleadoId}/foto?v=${Date.now()}`;
          await tx.empleadoFicha.upsert({ where: { empleadoId: v.empleadoId }, create: { empleadoId: v.empleadoId, fotoUrl }, update: { fotoUrl } });
        }
        await tx.erpVinculo.update({
          where: { empleadoId: v.empleadoId },
          data: {
            camposErp,
            datosTraidos: new Date(),
            // Del canal: su unidad del ERP y su puesto del organigrama (solo para mostrar).
            ...(p
              ? {
                  unidad: p.unit_label ?? p.unit,
                  puestoId: p.position,
                  puesto: p.position ? (puestos.get(p.position)?.title ?? null) : null,
                }
              : {}),
            ...(foto ? { fotoSha: foto.sha } : {}),
          },
        });
        // Con el motor calculando a la vez (los dias al ERP corren cada 5 minutos) el servidor puede
        // tardar en volver a esta transaccion: los 5 s de fabrica no alcanzaron el 2026-11-17.
      }, { timeout: 60_000, maxWait: 15_000 });
      const cambiaCargo = !!cargo && cambios.some((c) => c.campo === 'cargo' && c.regla === 'erp');
      if (cambiaCargo) {
        await this.areas.asignarCargo(u.empresaId, u.id, v.empleadoId, cargo, { desdeErp: true });
        cargos++;
      }
      if (Object.keys(datos).length || traeContacto || daDeBaja || cambiaCargo || foto || cambianOtros) {
        fichasCambiadas++;
        await this.auditar(u, 'erp.traer_datos', 'empleado_ficha', String(v.empleadoId), antes, {
          erpEmpleado: v.erpEmpleado,
          campos: Object.keys(datos).filter((c) => !quitados.includes(c)),
          // Solo los nombres: el valor de lo que se borro no se guarda.
          ...(quitados.length ? { quitados } : {}),
          contacto: traeContacto,
          ...(foto ? { foto: true } : {}),
          ...(cambianOtros
            ? { otrosCargos: otros, ...(cambiaConformidad ? { conformidadDe: conformidad } : {}), ...(cambiaVistoBueno ? { vistoBuenoErp } : {}) }
            : {}),
          baja: daDeBaja,
          ...(cambiaCargo ? { cargo } : {}),
        });
      }
      if (daDeBaja) {
        bajas++;
        await this.areas.cerrarCuentaDeBaja(u.empresaId, v.empleadoId, u.id);
      }
      if (alErp.length && (await this.cola.encolarContacto(u.empresaId, v.empleadoId))) contactosAlErp++;
    }
    // Una baja o un cargo mueven la cadena de mando: los roles la siguen (ADR-024), una vez al final.
    const rolesCambiados = bajas || cargos || catalogo || otrosCambiados ? await this.areas.sincronizarRoles(u.empresaId, u.id) : [];
    return { fichas: vinculos.length, fichasCambiadas, bajas, cargos, rolesCambiados, contactosAlErp, catalogo };
  }

  /**
   * La actualizacion automatica (ADR-048): al arrancar y cada 15 minutos, cada empresa con
   * la integracion y la opcion prendidas trae los cambios del ERP, como el
   * boton "Aplicar a todas" (cargos incluidos, ADR-052) pero sin contacto
   * hacia el ERP.
   */
  async actualizarSolo(): Promise<void> {
    try {
      const ajustes = await this.prisma.client.ajuste.findMany({ where: { clave: CLAVE_AJUSTE_ERP }, select: { empresaId: true } });
      for (const { empresaId } of ajustes) {
        const a = await this.ajuste(empresaId);
        if (!a.activa || !a.automatico) continue;
        const cuando = new Date().toISOString();
        let valor: Record<string, unknown>;
        try {
          const r = await this.aplicar({ empresaId, id: null }, undefined, { contactoAlErp: false });
          valor = { cuando, ok: true, fichasCambiadas: r.fichasCambiadas, bajas: r.bajas, cargos: r.cargos };
          if (r.fichasCambiadas) this.log.log(`Actualizacion automatica: ${r.fichasCambiadas} fichas cambiadas, ${r.bajas} bajas`);
        } catch (e) {
          valor = { cuando, ok: false, error: (e as Error).message };
          this.log.warn(`La actualizacion automatica fallo: ${(e as Error).message}`);
        }
        await this.prisma.client.ajuste.upsert({
          where: { empresaId_clave: { empresaId, clave: CLAVE_ULTIMA } },
          create: { empresaId, clave: CLAVE_ULTIMA, valor: valor as Prisma.InputJsonObject },
          update: { valor: valor as Prisma.InputJsonObject },
        });
      }
    } catch (e) {
      this.log.error(`La actualizacion automatica no pudo correr: ${(e as Error).message}`);
    }
  }

  // ---------- ajustes de asistencia del ERP (ADR-116) ----------

  resumenAjustes(u: UsuarioSesion) {
    return this.ajustesErp.resumen(u.empresaId);
  }

  /** "Traer ahora": consulta el ERP sin esperar la vuelta de cada 5 minutos. */
  async traerAjustes(u: UsuarioSesion) {
    if (!(await this.ajuste(u.empresaId)).ajustes) throw new BadRequestException('Prende primero «Ajustes de asistencia desde el ERP»');
    await this.ajustesErp.traer(u.empresaId);
    return this.ajustesErp.resumen(u.empresaId);
  }

  // ---------- asuetos del Calendario del ERP (ADR-123) ----------

  resumenAsuetos(u: UsuarioSesion) {
    return this.asuetosErp.resumen(u.empresaId);
  }

  async traerAsuetos(u: UsuarioSesion) {
    if (!(await this.ajuste(u.empresaId)).activa) throw new BadRequestException('Prende primero la integración');
    await this.asuetosErp.traer(u.empresaId);
    return this.asuetosErp.resumen(u.empresaId);
  }

  // ---------- vacaciones colectivas del ERP (2026-11-18) ----------

  resumenColectivas(u: UsuarioSesion) {
    return this.colectivasErp.resumen(u.empresaId);
  }

  /** "Traer ahora": consulta el ERP y vuelve a pasar la lista a la app (crea lo que falte). */
  async traerColectivas(u: UsuarioSesion) {
    if (!(await this.ajuste(u.empresaId)).activa) throw new BadRequestException('Prende primero la integración');
    await this.colectivasErp.traer(u.empresaId, true);
    return this.colectivasErp.resumen(u.empresaId);
  }

  // ---------- marcas al ERP (fase 2) ----------

  resumenMarcas(u: UsuarioSesion) {
    return this.marcas.resumen(u.empresaId);
  }

  async reintentarMarcas(u: UsuarioSesion) {
    const n = await this.marcas.reintentar(u.empresaId);
    if (n) await this.auditar(u, 'erp.reintentar_marcas', 'erp_marca', null, null, { cantidad: n });
    return { reintentadas: n };
  }

  // ---------- asistencia al ERP (fase 3) ----------

  resumenAsistencia(u: UsuarioSesion, calcular: boolean) {
    return this.asistencia.resumen(u.empresaId, calcular);
  }

  async reintentarAsistencia(u: UsuarioSesion) {
    const n = await this.asistencia.reintentar(u.empresaId);
    if (n) await this.auditar(u, 'erp.reintentar_asistencia', 'erp_asistencia', null, null, { cantidad: n });
    return { reintentados: n };
  }

  resumenDiario(u: UsuarioSesion, calcular: boolean) {
    return this.diario.resumen(u.empresaId, calcular);
  }

  async reintentarDiario(u: UsuarioSesion) {
    const n = await this.diario.reintentar(u.empresaId);
    if (n) await this.auditar(u, 'erp.reintentar_diario', 'erp_dia', null, null, { cantidad: n });
    return { reintentados: n };
  }

  // ---------- permisos al ERP (fase 4) ----------

  resumenPermisos(u: UsuarioSesion) {
    return this.permisosErp.resumen(u.empresaId);
  }

  async reintentarPermisos(u: UsuarioSesion) {
    const n = await this.permisosErp.reintentar(u.empresaId);
    if (n) await this.auditar(u, 'erp.reintentar_permisos', 'erp_permiso', null, null, { cantidad: n });
    return { reintentados: n };
  }

  // ---------- saldos de vacaciones al ERP (fase 4b) ----------

  resumenVacaciones(u: UsuarioSesion) {
    return this.vacacionesErp.resumen(u.empresaId);
  }

  async reintentarVacaciones(u: UsuarioSesion) {
    const n = await this.vacacionesErp.reintentar(u.empresaId);
    if (n) await this.auditar(u, 'erp.reintentar_vacaciones', 'erp_vacacion', null, null, { cantidad: n });
    return { reintentados: n };
  }

  /** El saldo de la app contra el del ERP, persona por persona (hoy, en la zona de la empresa). */
  async compararVacaciones(u: UsuarioSesion) {
    const empresa = await this.prisma.client.empresa.findUnique({ where: { id: u.empresaId }, select: { timezone: true } });
    const hoy = horaParaErp(new Date(), empresa?.timezone ?? 'America/La_Paz').slice(0, 10);
    return this.vacacionesErp.comparar(u.empresaId, hoy);
  }

  // ---------- control (fase 6) ----------

  /** El ultimo control guardado (el de anoche o el ultimo "Revisar ahora"). */
  ultimoControl(u: UsuarioSesion) {
    return this.control.ultimo(u.empresaId);
  }

  async revisarControl(u: UsuarioSesion) {
    if (!this.erp.configurado) throw new BadRequestException('Falta la direccion o la clave del ERP en el servidor');
    try {
      return await this.control.revisar(u.empresaId, 'manual');
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  // ---------- envios al ERP ----------

  envios(u: UsuarioSesion, tipo: TipoEnvio = 'contacto') {
    return this.cola.resumen(u.empresaId, tipo);
  }

  async reintentar(u: UsuarioSesion, ids?: number[], tipo: TipoEnvio = 'contacto') {
    const n = await this.cola.reintentar(u.empresaId, ids, tipo);
    if (n) await this.auditar(u, 'erp.reintentar', 'erp_envio', null, null, { ids: ids ?? 'todos', cantidad: n });
    return { reintentados: n };
  }

  private async auditar(
    u: Actor,
    accion: string,
    entidad: string,
    entidadId: string | null,
    antes: unknown,
    despues: unknown,
  ) {
    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad,
        entidadId,
        antes: antes === null ? Prisma.JsonNull : JSON.parse(JSON.stringify(antes)),
        despues: despues === null ? Prisma.JsonNull : JSON.parse(JSON.stringify(despues)),
      },
    });
  }
}
