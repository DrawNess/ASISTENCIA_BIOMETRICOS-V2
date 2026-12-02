import { BadRequestException, Controller, Get, Param, ParseIntPipe, Query, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  REGLAS_FINANZAS_POR_DEFECTO,
  REGLAS_SANCION,
  limpiarReglasHorasExtra,
  recortar,
  type FormaLectura,
  type ReglasFinanzas,
  type ReglasHorasExtra,
} from '@asistencia/domain';
import {
  PERMISOS,
  PERMISOS_DE_PLANILLA,
  PERMISOS_POR_ROL,
  ROLES,
  ROL_LABEL,
  gobernableDesdeErp,
  type PermisoClave,
  type UsuarioSesion,
} from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService } from '../reportes/reportes.service';
import { PermisosService } from '../permisos/permisos.service';
import { AdelantosService } from '../adelantos/adelantos.service';
import { CONFIG_DEFAULT, VacacionesService } from '../vacaciones/vacaciones.service';
import { ajustesDesdeErp, feriadosDeLaEmpresa, hoyDe } from './ajustes-copia';
import { MarcasFueraService } from '../movil/marcas-fuera.service';
import { PermisosAccesoService } from '../auth/permisos-acceso.service';
import { Alcance, CUALQUIER_ALCANCE, LlaveActual, LlaveGuard } from './llave.guard';
import type { LlaveDelPedido } from './llaves.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** El ERP pide como mucho dos meses por llamada; mas que esto es un error o un abuso. */
const MAX_DIAS_REPORTE = 93;

const historialSchema = z.object({
  eje: z.enum(['permiso', 'solicitud', 'aprobacion']).optional(),
  desde: z.string().regex(FECHA).optional(),
  hasta: z.string().regex(FECHA).optional(),
  estado: z.enum(['solicitado', 'aprobado_jefe', 'aprobado', 'rechazado', 'cancelado']).optional(),
  tipo: z.enum(['vacacion', 'licencia_medica', 'permiso_goce', 'permiso_sin_goce', 'compensacion', 'cumpleanos', 'otro']).optional(),
  empleadoId: z.coerce.number().int().positive().optional(),
});

// Lo que sale de cada respuesta: los campos que el ERP usa (los paso su sesion el 2026-11-16).
// Un campo nuevo en la app no sale por aca hasta que se agregue a su forma.
const PERSONA = { nombreCompleto: true } as const;

const FORMA_REPORTE = {
  desde: true,
  hasta: true,
  empleados: {
    empleadoId: true,
    erpEmpleado: true,
    pin: true,
    nombre: true,
    sucursal: true,
    area: true,
    cargo: true,
    dias: {
      fecha: true,
      laborable: true,
      feriadoNombre: true,
      permiso: true,
      permisoTipo: true,
      permisoParcial: true,
      nMarcas: true,
      turnoNombre: true,
      revisar: true,
      retrasoMin: true,
      saleTempranoMin: true,
      regresoTardeAlmuerzoMin: true,
      saleTempranoAlmuerzoMin: true,
      horasTrabajadas: true,
      horasEsperadas: true,
      horasFaltantes: true,
      extrasHoras: true,
      asignaciones: { rol: true, esperado: true, marca: true },
      delCelular: { id: true, hora: true, estado: true },
      huerfanas: true,
      // Las marcas del dia con lo que es cada una y lo trabajado fuera del horario (ADR-132).
      marcasDelDia: { marcacionId: true, hora: true, diaOffset: true, origen: true, rol: true, elegida: true },
      marcasExtra: { marcacionId: true, hora: true, origen: true },
      salidaElegida: { marcacionId: true, hora: true, por: true, en: true },
      tramosExtra: { desde: true, hasta: true, horas: true },
      horasTramosExtra: true,
      tramoAbierto: true,
      // De donde sale cada lugar y las horas extra, y las correcciones del ERP ya aplicadas (ADR-136).
      origenes: true,
      ajustesErp: true,
      rectificacionPendiente: true,
      // La tolerancia de un dia que rigio (ADR-134).
      tolerancia: { id: true, origen: true, motivo: true, minutos: true },
      // El horario especial de RR.HH. que rigio ese dia (ADR-138): el esperado de `asignaciones` ya es el suyo.
      horarioEspecial: { id: true, origen: true, motivo: true },
    },
  },
} as const satisfies FormaLectura;

const FORMA_PERMISO = {
  id: true,
  empleadoId: true,
  erpEmpleado: true,
  tipo: true,
  estado: true,
  creado: true,
  fechaDesde: true,
  fechaHasta: true,
  medioDia: true,
  minutos: true,
  horaDesde: true,
  horaHasta: true,
  motivo: true,
  rechazoMotivo: true,
  etapaRechazo: true,
  rechazadoEn: true,
  canceladoEn: true,
  vistoBuenoEn: true,
  aprobadoJefeEn: true,
  confirmadoEn: true,
  aprobadoRrhhEn: true,
  mensajes: true,
  documento: true,
  solicitadoPor: PERSONA,
  vistoBuenoPor: PERSONA,
  aprobadoJefePor: PERSONA,
  confirmadoPor: PERSONA,
  aprobadoRrhhPor: PERSONA,
  empleado: { id: true, pin: true, emailCorporativo: true, nombre: true, sucursal: { codigo: true, nombre: true } },
} as const satisfies FormaLectura;

const FORMA_ADELANTO = {
  id: true,
  erpEmpleado: true,
  cuotas: true,
  cuota: true,
  monto: true,
  debe: true,
  estado: true,
  estadoTexto: true,
  creado: true,
  motivo: true,
  rechazoMotivo: true,
  resueltoPor: true,
  resueltoEn: true,
  carta: { subidaEn: true },
  empleado: { id: true, pin: true, emailCorporativo: true, nombre: true, sucursal: true },
} as const satisfies FormaLectura;

const FORMA_VACACIONES = {
  hoy: true,
  totales: { diasPendientes: true, conAcumulacion: true, deVacacionHoy: true },
  filas: {
    empleadoId: true,
    erpEmpleado: true,
    pin: true,
    nombre: true,
    sucursal: true,
    saldo: true,
    ganados: true,
    tomados: true,
    tomadosPrevios: true,
    proporcionalEnCurso: true,
    gestionesSinTomar: true,
  },
} as const satisfies FormaLectura;

const FORMA_PREVIA = { aplica: true, saldoDespues: true, dias: true, periodo: true, maxPeriodos: true } as const satisfies FormaLectura;

const FORMA_MARCA = {
  id: true,
  fecha: true,
  hora: true,
  latitud: true,
  longitud: true,
  precisionM: true,
  mapa: true,
  comentario: true,
  estado: true,
  revisadoPor: true,
  celular: true,
  simulada: true,
  foto: true,
  fotoBorrada: true,
  alertas: true,
  empleado: { id: true, nombre: true },
} as const satisfies FormaLectura;

/**
 * Lo que otro sistema (el ERP) lee de la app, con su llave (ADR-118). Solo GET.
 * Cada ruta dice que alcance pide; las respuestas son las de la web, recortadas
 * a lo que el ERP usa, con el codigo del ERP de cada persona para emparejar.
 */
@Controller('integracion')
@UseGuards(LlaveGuard)
export class LecturaController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportes: ReportesService,
    private readonly permisos: PermisosService,
    private readonly adelantos: AdelantosService,
    private readonly vacaciones: VacacionesService,
    private readonly marcas: MarcasFueraService,
    private readonly acceso: PermisosAccesoService,
  ) {}

  /** Que la llave vale y que puede leer: para la lista de chequeo del ERP. Sin datos de nadie. */
  @Get('estado')
  @Alcance(CUALQUIER_ALCANCE)
  estado(@LlaveActual() llave: LlaveDelPedido) {
    return { ok: true, llave: llave.nombre, alcances: llave.alcances, hora: new Date().toISOString() };
  }

  /**
   * El catalogo de los permisos de la app que el ERP puede definir (ADR-119):
   * Personal, Equipo y Toda la empresa, sin el grupo Sistema ni lo que tiene
   * candado. El ERP arma su pantalla con esto, asi no se desfasa cuando la app
   * suma un permiso. No son datos de nadie: basta una llave valida.
   */
  @Get('permisos/catalogo')
  @Alcance(CUALQUIER_ALCANCE)
  catalogoPermisos() {
    return {
      roles: ROLES.map((r) => ({ clave: r, etiqueta: ROL_LABEL[r] })),
      permisos: PERMISOS.filter(gobernableDesdeErp).map((p) => ({
        clave: p.clave,
        grupo: p.grupo,
        etiqueta: p.label,
        descripcion: p.descripcion,
        planilla: PERMISOS_DE_PLANILLA.includes(p.clave),
        deFabrica: Object.fromEntries(ROLES.map((r) => [r, PERMISOS_POR_ROL[r].includes(p.clave)])),
      })),
    };
  }

  /**
   * Lo que la app tiene guardado HOY como propio (lo que regiria si el ERP no
   * definiera los permisos), en la forma del bloque `app_permissions`: cambios
   * por rol y excepciones por codigo de empleado, solo diferencias con fabrica
   * y solo claves del catalogo (ADR-119). El ERP lo trae antes de encender su
   * interruptor; si no, ese dia todo volveria a fabrica. `sinVinculo` nombra a
   * las cuentas con excepciones que todavia no estan vinculadas al ERP.
   */
  @Get('permisos/actual')
  @Alcance('personal')
  permisosActuales(@LlaveActual() llave: LlaveDelPedido) {
    return this.acceso.enLaApp(llave.empresaId);
  }

  @Get('reportes')
  @Alcance('asistencia')
  async reporte(
    @LlaveActual() llave: LlaveDelPedido,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
    @Query('empleadoId') empleadoId?: string,
  ) {
    if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) {
      throw new BadRequestException('Rango de fechas invalido (YYYY-MM-DD)');
    }
    const dias = (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000 + 1;
    if (dias > MAX_DIAS_REPORTE) throw new BadRequestException(`El rango es de ${MAX_DIAS_REPORTE} dias como mucho`);
    const id = empleadoId ? this.entero(empleadoId, 'empleadoId') : undefined;
    const empleados = await this.reportes.construir(llave.empresaId, desde, hasta, { empleadoId: id });
    const erp = await this.codigosErp(llave.empresaId);
    return recortar(
      { desde, hasta, empleados: empleados.map((e) => ({ ...e, erpEmpleado: erp.get(e.empleadoId) ?? null })) },
      FORMA_REPORTE,
    );
  }

  /** De la ficha no sale nada: si esta activa, su codigo del ERP y el biometrico donde marca. */
  @Get('empleados')
  @Alcance('personal')
  async empleados(@LlaveActual() llave: LlaveDelPedido, @Query('inactivos') inactivos?: string) {
    const filas = await this.prisma.client.empleado.findMany({
      where: { empresaId: llave.empresaId, ...(inactivos === '1' ? {} : { activo: true }) },
      select: {
        id: true,
        pin: true,
        nombre: true,
        activo: true,
        dispositivoHabitual: { select: { alias: true } },
        ficha: { select: { emailCorporativo: true } },
      },
      orderBy: [{ sucursalId: 'asc' }, { nombre: 'asc' }],
    });
    const erp = await this.codigosErp(llave.empresaId);
    return filas.map(({ ficha, ...e }) => ({ ...e, emailCorporativo: ficha?.emailCorporativo ?? null, erpEmpleado: erp.get(e.id) ?? null }));
  }

  @Get('permisos/historial')
  @Alcance('permisos')
  async historial(@LlaveActual() llave: LlaveDelPedido, @Query() query: Record<string, string>) {
    const limpio = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== ''));
    const f = historialSchema.safeParse(limpio);
    if (!f.success) throw new BadRequestException(f.error.issues[0]?.message ?? 'Filtros invalidos');
    const filas = await this.permisos.historial(this.lector(llave, 'permisos.gestionar'), f.data);
    const [erp, quien] = await Promise.all([this.codigosErp(llave.empresaId), this.pinYCorreo(llave.empresaId)]);
    return recortar(
      filas.map((p) => ({
        ...p,
        erpEmpleado: erp.get(p.empleadoId) ?? null,
        empleado: { ...p.empleado, ...(quien.get(p.empleadoId) ?? { emailCorporativo: null }) },
      })),
      FORMA_PERMISO,
    );
  }

  @Get('adelantos')
  @Alcance('adelantos')
  async listaAdelantos(@LlaveActual() llave: LlaveDelPedido) {
    const filas = await this.adelantos.listar(this.lector(llave, 'adelantos.ver'), {});
    const [erp, quien] = await Promise.all([this.codigosErp(llave.empresaId), this.pinYCorreo(llave.empresaId)]);
    return recortar(
      filas.map((a) => ({
        ...a,
        erpEmpleado: erp.get(a.empleado.id) ?? null,
        empleado: { ...a.empleado, ...(quien.get(a.empleado.id) ?? { pin: null, emailCorporativo: null }) },
      })),
      FORMA_ADELANTO,
    );
  }

  @Get('vacaciones')
  @Alcance('vacaciones')
  async tableroVacaciones(@LlaveActual() llave: LlaveDelPedido) {
    const t = await this.vacaciones.tablero(this.lector(llave, 'vacaciones.gestionar'), {});
    const erp = await this.codigosErp(llave.empresaId);
    return recortar(
      { ...t, filas: t.filas.map((f) => ({ ...f, erpEmpleado: erp.get(f.empleadoId) ?? null })) },
      FORMA_VACACIONES,
    );
  }

  /** La cuenta de una vacacion pedida: cuantos dias son y como queda el saldo. No guarda nada. */
  @Get('vacaciones/previa')
  @Alcance('vacaciones')
  async previa(
    @LlaveActual() llave: LlaveDelPedido,
    @Query('desde') desde = '',
    @Query('hasta') hasta = '',
    @Query('medioDia') medioDia = '',
    @Query('empleadoId') empleadoId = '',
    @Query('excluirId') excluirId?: string,
  ) {
    if (!FECHA.test(desde) || !FECHA.test(hasta)) throw new BadRequestException('Rango de fechas invalido');
    const previa = await this.vacaciones.previa(this.lector(llave, 'vacaciones.gestionar'), {
      tipo: 'vacacion',
      desde,
      hasta,
      medioDia: medioDia === '1' || medioDia === 'true',
      empleadoId: this.entero(empleadoId, 'empleadoId'),
      excluirId: excluirId ? this.entero(excluirId, 'excluirId') : undefined,
    });
    return recortar(previa, FORMA_PREVIA);
  }

  @Get('marcas-fuera/:id')
  @Alcance('marcas_celular')
  async marca(@LlaveActual() llave: LlaveDelPedido, @Param('id', ParseIntPipe) id: number) {
    const m = await this.marcas.detalle(this.lector(llave, 'marcas.fuera.revisar'), id);
    return recortar({ ...m, foto: m.foto ? `/integracion/marcas-fuera/${id}/foto` : null }, FORMA_MARCA);
  }

  @Get('marcas-fuera/:id/foto')
  @Alcance('marcas_celular')
  async foto(@LlaveActual() llave: LlaveDelPedido, @Param('id', ParseIntPipe) id: number, @Res() res: FastifyReply) {
    const f = await this.marcas.foto(this.lector(llave, 'marcas.fuera.revisar'), id);
    void res.header('Content-Type', f.mime).header('Cache-Control', 'private, no-store').send(Buffer.from(f.datos));
  }

  @Get('horarios/semanales')
  @Alcance('horarios')
  horarios(@LlaveActual() llave: LlaveDelPedido) {
    return this.prisma.client.horarioSemanal.findMany({
      where: { empresaId: llave.empresaId },
      select: {
        nombre: true,
        esDefault: true,
        dias: {
          select: {
            diaSemana: true,
            turno: { select: { nombre: true, bloques: { orderBy: { orden: 'asc' }, select: { horaInicio: true, horaFin: true } } } },
          },
          orderBy: { diaSemana: 'asc' },
        },
      },
      // El mismo orden que la pantalla de horarios: primero el de fabrica.
      orderBy: [{ esDefault: 'desc' }, { nombre: 'asc' }],
    });
  }

  /**
   * Los feriados que la app aplica: con los ajustes del ERP prendidos, los del ERP (una sola
   * lista, sin repetidos, 2026-11-18); si no, la tabla de la app. `origen` dice de donde salen.
   */
  @Get('config/feriados')
  @Alcance('horarios')
  async feriados(@LlaveActual() llave: LlaveDelPedido) {
    const filas = await feriadosDeLaEmpresa(this.prisma, llave.empresaId);
    return filas.map((f) => ({ fecha: f.fecha, nombre: f.nombre, recargo: f.recargo, origen: typeof f.id === 'string' ? 'erp' : 'app' }));
  }

  /**
   * Las reglas PROPIAS de la app, con los nombres con que el ERP las publica en
   * `integration_settings` (ADR-116 y 117): la tolerancia, las reglas de descuento
   * y las reglas de las solicitudes. Sirve para compararlas con las del ERP antes
   * de que la app empiece a tomarlas de alla, y que ningun dia ya calculado cambie.
   * Son las guardadas en la app aunque hoy ya rijan las del ERP (`governed_by_erp`).
   */
  @Get('config/reglas')
  @Alcance('horarios')
  async reglas(@LlaveActual() llave: LlaveDelPedido) {
    const empresaId = llave.empresaId;
    const [tolerancias, ajustes, hoy, delErp, toleranciasDia] = await Promise.all([
      this.prisma.client.reglaTolerancia.findMany({
        where: { empresaId },
        include: { sucursal: { select: { codigo: true } }, empleado: { select: { nombre: true, erpVinculo: { select: { erpEmpleado: true } } } } },
        orderBy: [{ ambito: 'asc' }, { vigenteDesde: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.client.ajuste.findMany({ where: { empresaId, clave: { in: ['vacaciones', 'finanzas', 'horas_extra'] } } }),
      hoyDe(this.prisma, empresaId),
      ajustesDesdeErp(this.prisma, empresaId),
      this.prisma.client.toleranciaDia.findMany({ where: { empresaId, anulada: null }, orderBy: { desde: 'asc' } }),
    ]);
    // Las sucursales y la gente de los dias con tolerancia, con los codigos que el ERP conoce (ADR-134):
    // las personas van resueltas (las activas de esas sucursales y las elegidas), como manda el ERP las suyas.
    const [sucTol, empTol] = await Promise.all([
      this.prisma.client.sucursal.findMany({
        where: { empresaId, id: { in: [...new Set(toleranciasDia.flatMap((t) => t.sucursalIds))] } },
        select: { id: true, codigo: true },
      }),
      toleranciasDia.length
        ? this.prisma.client.empleado.findMany({
            where: { empresaId, OR: [{ activo: true }, { id: { in: [...new Set(toleranciasDia.flatMap((t) => t.empleadoIds))] } }] },
            select: { id: true, nombre: true, activo: true, sucursalId: true, erpVinculo: { select: { erpEmpleado: true } } },
          })
        : Promise.resolve([]),
    ]);
    const codigoSuc = new Map(sucTol.map((x) => [x.id, x.codigo]));
    const alcanza = (t: (typeof toleranciasDia)[number]) =>
      empTol.filter((e) =>
        t.sucursalIds.length === 0 && t.empleadoIds.length === 0
          ? e.activo
          : t.empleadoIds.includes(e.id) || (e.activo && t.sucursalIds.includes(e.sucursalId)),
      );
    const dia = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
    const valores = (t: { entradaMin: number; almuerzoMin: number; ventanaEntradaMin: number; ventanaAlmuerzoMin: number; ventanaSalidaMin: number }) => ({
      entry_minutes: t.entradaMin,
      lunch_minutes: t.almuerzoMin,
      entry_window: t.ventanaEntradaMin,
      lunch_window: t.ventanaAlmuerzoMin,
      exit_window: t.ventanaSalidaMin,
    });
    // La de toda la empresa que rige hoy, con la misma preferencia del calculo: la que tiene fecha le gana a la que no.
    const deTodos = tolerancias
      .filter((t) => t.ambito === 'empresa' && (!t.vigenteDesde || dia(t.vigenteDesde)! <= hoy) && (!t.vigenteHasta || dia(t.vigenteHasta)! >= hoy))
      .sort((a, b) => Number(!!b.vigenteDesde) - Number(!!a.vigenteDesde))[0];
    const valor = (clave: string) => (ajustes.find((a) => a.clave === clave)?.valor ?? null) as Record<string, unknown> | null;
    const finanzas = (valor('finanzas') ?? {}) as Partial<ReglasFinanzas>;
    const bloqueados = Array.isArray(finanzas.bloqueados) ? finanzas.bloqueados : [];
    const codigos = bloqueados.length
      ? await this.prisma.client.erpVinculo.findMany({
          where: { empresaId, empleadoId: { in: bloqueados.map((b) => b.empleadoId) } },
          select: { empleadoId: true, erpEmpleado: true, empleado: { select: { nombre: true } } },
        })
      : [];
    const escala = REGLAS_SANCION.escalaAtrasos;
    return {
      /** Si la app ya toma los ajustes del ERP: lo de abajo sigue siendo lo propio, guardado para cuando vuelva a regir. */
      governed_by_erp: delErp,
      today: hoy,
      tolerance: deTodos
        ? { from: dia(deTodos.vigenteDesde), ...valores(deTodos) }
        : { from: null, entry_minutes: 5, lunch_minutes: 0, entry_window: 180, lunch_window: 90, exit_window: 180 },
      /** Todas las que tiene la app. El ERP publica una sola para toda la empresa: las de una sucursal o una persona no tienen donde ir. */
      tolerance_all: tolerancias.map((t) => ({
        scope: t.ambito === 'empresa' ? 'company' : t.ambito === 'sucursal' ? 'branch' : 'employee',
        branch: t.sucursal?.codigo ?? null,
        employee: t.empleado?.erpVinculo?.erpEmpleado ?? null,
        employee_name: t.empleado?.nombre ?? null,
        from: dia(t.vigenteDesde),
        to: dia(t.vigenteHasta),
        ...valores(t),
      })),
      /**
       * Los dias con tolerancia que pone RR.HH. en la app (ADR-134): un paro, una marcha. Van encima
       * de la tolerancia de siempre, tambien con la del ERP. `minutes` null = todo el dia sin atrasos.
       * Sin sucursales ni personas = toda la empresa.
       */
      tolerance_days: toleranciasDia.map((t) => ({
        id: `APP-TD-${t.id}`,
        /** Como se eligio en la app; `employees` ya trae a todas las personas que alcanza. */
        scope: t.sucursalIds.length === 0 && t.empleadoIds.length === 0 ? 'company' : t.empleadoIds.length === 0 ? 'branches' : t.sucursalIds.length === 0 ? 'employees' : 'branches_and_employees',
        from: dia(t.desde),
        to: dia(t.hasta),
        reason: t.motivo,
        minutes: t.minutos,
        branches: t.sucursalIds.map((id) => codigoSuc.get(id) ?? null).filter((c): c is string => c !== null),
        /** Los codigos del ERP de todas las personas que alcanza (sin vinculo con el ERP, no van). */
        employees: alcanza(t).flatMap((e) => (e.erpVinculo?.erpEmpleado ? [e.erpVinculo.erpEmpleado] : [])),
        created_at: t.creado.toISOString(),
      })),
      /** Las del reglamento (articulo 45): en la app son fijas, no se configuran. */
      rules: {
        from: null,
        absence_after: REGLAS_SANCION.minutosInasistencia,
        late_scale: escala.map((t, i) => ({
          min_from: i === 0 ? 0 : escala[i - 1]!.hasta + 1,
          min_to: Number.isFinite(t.hasta) ? t.hasta : null,
          days: t.dias,
        })),
        half_absence_days: REGLAS_SANCION.sancionMedioDia,
        full_absence_days: REGLAS_SANCION.sancionDia,
      },
      request_rules: {
        vacation: { ...CONFIG_DEFAULT, ...(valor('vacaciones') ?? {}) },
        advance_and_loan: {
          ...REGLAS_FINANZAS_POR_DEFECTO,
          ...finanzas,
          anticipo: { ...REGLAS_FINANZAS_POR_DEFECTO.anticipo, ...(finanzas.anticipo ?? {}) },
          prestamo: { ...REGLAS_FINANZAS_POR_DEFECTO.prestamo, ...(finanzas.prestamo ?? {}) },
          bloqueados: bloqueados.map((b) => {
            const c = codigos.find((x) => x.empleadoId === b.empleadoId);
            return { employee: c?.erpEmpleado ?? null, name: c?.empleado.nombre ?? null, motivo: b.motivo };
          }),
        },
        overtime: limpiarReglasHorasExtra(valor('horas_extra') as Partial<ReglasHorasExtra> | null),
      },
    };
  }

  /**
   * Los servicios piden un usuario para saber hasta donde ve. La llave no es
   * una cuenta: se arma un lector sin ficha, con el unico permiso de lectura que
   * esa consulta necesita, y solo se le pasa a metodos que leen.
   */
  private lector(llave: LlaveDelPedido, permiso: PermisoClave): UsuarioSesion {
    return {
      id: 0,
      empresaId: llave.empresaId,
      email: `llave:${llave.clave}`,
      rol: 'trabajador',
      nombreCompleto: llave.nombre,
      empleadoId: null,
      canEditMarks: false,
      permisos: [permiso],
    };
  }

  /** El codigo del ERP de cada persona vinculada ('HR-EMP-00001'): con eso el ERP empareja sin adivinar por nombre. */
  private async codigosErp(empresaId: number): Promise<Map<number, string>> {
    const filas = await this.prisma.client.erpVinculo.findMany({
      where: { empresaId, erpEmpleado: { not: null } },
      select: { empleadoId: true, erpEmpleado: true },
    });
    return new Map(filas.map((v) => [v.empleadoId, v.erpEmpleado!]));
  }

  /**
   * El pin y el correo corporativo de cada persona: con eso el ERP enlaza a quien todavia no tiene
   * vinculo (su orden es codigo del ERP, pin, correo, nombre).
   */
  private async pinYCorreo(empresaId: number): Promise<Map<number, { pin: string; emailCorporativo: string | null }>> {
    const filas = await this.prisma.client.empleado.findMany({
      where: { empresaId },
      select: { id: true, pin: true, ficha: { select: { emailCorporativo: true } } },
    });
    return new Map(filas.map((e) => [e.id, { pin: e.pin, emailCorporativo: e.ficha?.emailCorporativo ?? null }]));
  }

  private entero(texto: string, campo: string): number {
    const n = Number(texto);
    if (!Number.isInteger(n) || n <= 0) throw new BadRequestException(`${campo} invalido`);
    return n;
  }
}
