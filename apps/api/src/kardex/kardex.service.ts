import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import { antiguedad, horaParaErp, indicadoresAsistencia, mesesDelPeriodo } from '@asistencia/domain';
import type { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from '../config/areas.service';
import { ReportesService } from '../reportes/reportes.service';
import { VacacionesService } from '../vacaciones/vacaciones.service';
import { erpActivo } from '../integraciones/ajuste-erp';
import { LegajoService } from './legajo.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Lo que dice cada accion de la auditoria, en palabras, para el historial del kardex. */
const ACCIONES: Record<string, string> = {
  'empleado.cargo': 'Cambio de cargo',
  'empleado.editar': 'Cambio de área, sucursal o datos del empleado',
  'ficha.editar': 'RRHH editó la ficha',
  'ficha.actualizar_propia': 'Actualizó sus datos',
  'ficha.foto': 'Foto de perfil',
  'erp.traer_datos': 'Datos traídos del ERP',
  'erp.vincular': 'Vinculado con el ERP',
  'erp.ignorar': 'Marcado como "no va al ERP"',
  'erp.desvincular': 'Se quitó el vínculo con el ERP',
  'usuario.rol': 'Cambio de rol',
  'marca.crear_manual': 'Marca agregada a mano',
  'marca.borrar_manual': 'Marca borrada',
  'permiso.crear_solicitado': 'Pidió un permiso',
  'permiso.crear_aprobado': 'RRHH cargó un permiso aprobado',
  'permiso.aprobar_jefe': 'Su jefe aprobó un permiso',
  'permiso.aprobar_rrhh': 'RRHH aprobó un permiso',
  'permiso.rechazar': 'Se rechazó un permiso',
  'permiso.cancelar': 'Se canceló un permiso',
  'permiso.corregir': 'RRHH corrigió un permiso',
  'legajo.subir': 'Documento agregado al legajo',
  'legajo.editar': 'Documento del legajo editado',
  'legajo.archivar': 'Documento del legajo archivado',
};

/**
 * Kardex del trabajador (ADR-054): todo lo de una persona en una pagina,
 * para tomar decisiones. Junta lo que la app ya calcula, sin reglas nuevas:
 * la ficha y el organigrama, la asistencia con el motor de los reportes (del
 * periodo y mes por mes), las vacaciones, los permisos, el legajo, los datos
 * del ERP si hay integracion y el historial de la auditoria.
 */
@Injectable()
export class KardexService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
    private readonly reportes: ReportesService,
    private readonly vacaciones: VacacionesService,
    private readonly legajo: LegajoService,
  ) {}

  async obtener(u: UsuarioSesion, empleadoId: number, desdeQ?: string, hastaQ?: string) {
    if (!tiene(u, 'kardex.ver')) throw new ForbiddenException('No tenes acceso al kardex');
    const db = this.prisma.client;
    const e = await db.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: {
        id: true,
        pin: true,
        nombre: true,
        activo: true,
        observaciones: true,
        sucursal: { select: { codigo: true, nombre: true } },
        area: { select: { nombre: true, color: true } },
        empresa: { select: { timezone: true } },
        usuario: { select: { id: true, email: true, rol: true } },
        ficha: {
          select: {
            nombres: true,
            apellidoPaterno: true,
            apellidoMaterno: true,
            ci: true,
            fechaNacimiento: true,
            genero: true,
            estadoCivil: true,
            telefono: true,
            emailCorporativo: true,
            emailPersonal: true,
            cargo: true,
            fechaIngreso: true,
            tipoContrato: true,
            salarioBasico: true,
            fotoUrl: true,
          },
        },
        erpVinculo: true,
      },
    });
    if (!e) throw new NotFoundException('Empleado no encontrado');

    const hoy = horaParaErp(new Date(), e.empresa.timezone).slice(0, 10);
    if ((desdeQ && !FECHA.test(desdeQ)) || (hastaQ && !FECHA.test(hastaQ))) throw new BadRequestException('Fechas invalidas');
    // Por defecto, los ultimos 12 meses: desde el primero del mes, hace 11 meses, hasta hoy.
    const [y, m] = hoy.split('-').map(Number) as [number, number];
    const inicio = new Date(Date.UTC(y, m - 1 - 11, 1)).toISOString().slice(0, 10);
    const desde = desdeQ ?? inicio;
    const hasta = hastaQ ?? hoy;
    if (desde > hasta) throw new BadRequestException('La fecha desde es posterior a la fecha hasta');

    const filtros = { empleadoId, incluirInactivos: true };
    const meses = mesesDelPeriodo(desde, hasta);
    const [total, porMes, vacaciones, permisos, legajo, superior, aprobador, erp] = await Promise.all([
      this.reportes.construir(u.empresaId, desde, hasta, filtros),
      Promise.all(meses.map((x) => this.reportes.construir(u.empresaId, x.desde, x.hasta, filtros))),
      this.vacaciones.detalleDe(u.empresaId, empleadoId),
      db.permiso.findMany({
        where: {
          empresaId: u.empresaId,
          empleadoId,
          OR: [{ fechaHasta: { gte: new Date(`${desde}T00:00:00Z`) } }, { estado: { in: ['solicitado', 'aprobado_jefe'] } }],
        },
        select: { id: true, tipo: true, fechaDesde: true, fechaHasta: true, medioDia: true, estado: true, motivo: true },
        orderBy: { fechaDesde: 'desc' },
        take: 60,
      }),
      this.legajo.listar(u, empleadoId),
      this.areas.superiorInmediato(u.empresaId, empleadoId),
      this.areas.aprobadorDe(u.empresaId, empleadoId, e.usuario?.id ?? null),
      e.erpVinculo?.erpEmpleado && (await erpActivo(this.prisma, u.empresaId))
        ? { empleado: e.erpVinculo.erpEmpleado, nombre: e.erpVinculo.erpNombre, datos: e.erpVinculo.datosErp, campos: e.erpVinculo.camposErp }
        : null,
    ]);

    const resumen = total[0]?.resumen ?? null;
    const f = e.ficha;
    const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
    return {
      empleado: {
        id: e.id,
        pin: e.pin,
        nombre: e.nombre,
        activo: e.activo,
        observaciones: e.observaciones,
        sucursal: e.sucursal,
        area: e.area,
        usuario: e.usuario ? { email: e.usuario.email, rol: e.usuario.rol } : null,
      },
      ficha: f
        ? {
            ...f,
            nombreCompleto: [f.nombres, f.apellidoPaterno, f.apellidoMaterno].filter(Boolean).join(' ') || null,
            fechaNacimiento: iso(f.fechaNacimiento),
            fechaIngreso: iso(f.fechaIngreso),
            salarioBasico: f.salarioBasico === null ? null : Number(f.salarioBasico),
          }
        : null,
      antiguedad: antiguedad(iso(f?.fechaIngreso), hoy),
      jefeDirecto: this.areas.describirSuperior(superior),
      aprueba: this.areas.describirAprobador(aprobador),
      erp,
      periodo: { desde, hasta, hoy },
      asistencia: {
        resumen,
        indicadores: resumen ? indicadoresAsistencia(resumen) : null,
        meses: meses.map((x, i) => {
          const r = porMes[i]?.[0]?.resumen ?? null;
          return { mes: x.mes, resumen: r, indicadores: r ? indicadoresAsistencia(r) : null };
        }),
      },
      vacaciones: { resumen: vacaciones.resumen, consumos: vacaciones.consumos.slice(0, 10) },
      permisos: permisos.map((p) => ({ ...p, fechaDesde: iso(p.fechaDesde), fechaHasta: iso(p.fechaHasta) })),
      legajo,
      historial: await this.historial(u.empresaId, empleadoId, e.usuario?.id ?? null),
    };
  }

  /** Lo que paso con la persona segun la auditoria: ficha, cargo, rol, marcas a mano, permisos y legajo. */
  private async historial(empresaId: number, empleadoId: number, usuarioId: number | null) {
    const permisoIds = (
      await this.prisma.client.permiso.findMany({ where: { empresaId, empleadoId }, select: { id: true } })
    ).map((p) => String(p.id));
    const id = String(empleadoId);
    const donde: Prisma.AuditoriaWhereInput[] = [
      { entidad: { in: ['empleado', 'empleado_ficha'] }, entidadId: id },
      { entidad: 'marcacion', despues: { path: ['empleadoId'], equals: empleadoId } },
      { entidad: 'documento_empleado', despues: { path: ['empleadoId'], equals: empleadoId } },
    ];
    if (permisoIds.length) donde.push({ entidad: 'permiso', entidadId: { in: permisoIds } });
    if (usuarioId) donde.push({ entidad: 'usuario', entidadId: String(usuarioId), accion: 'usuario.rol' });
    const filas = await this.prisma.client.auditoria.findMany({
      where: { empresaId, OR: donde },
      include: { usuario: { select: { nombreCompleto: true, email: true } } },
      orderBy: { cuando: 'desc' },
      take: 80,
    });
    return filas.map((a) => ({
      id: a.id,
      cuando: a.cuando,
      accion: a.accion,
      texto: ACCIONES[a.accion] ?? a.accion,
      quien: a.usuario ? a.usuario.nombreCompleto || a.usuario.email : 'El sistema',
      detalle: this.detalle(a.accion, a.antes, a.despues),
    }));
  }

  /** Una linea corta con lo que cambio, para las acciones que lo dicen. */
  private detalle(accion: string, antes: unknown, despues: unknown): string | null {
    const a = (antes ?? {}) as Record<string, unknown>;
    const d = (despues ?? {}) as Record<string, unknown>;
    const t = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));
    if (accion === 'empleado.cargo') return `${t(a['cargo'])} → ${t(d['cargo'])}${d['origen'] === 'erp' ? ' (del ERP)' : ''}`;
    if (accion === 'usuario.rol') return `${t(a['rol'])} → ${t(d['rol'])}${d['motivo'] ? `: ${String(d['motivo'])}` : ''}`;
    if (accion === 'erp.traer_datos') {
      const campos = Array.isArray(d['campos']) ? (d['campos'] as string[]) : [];
      const extra = [d['cargo'] ? `cargo ${String(d['cargo'])}` : null, d['baja'] ? 'baja' : null].filter(Boolean);
      return [...campos, ...extra].join(', ') || null;
    }
    if (accion.startsWith('marca.')) return [d['fecha'], d['hora'], d['motivo']].filter(Boolean).map(String).join(' · ') || null;
    if (accion.startsWith('legajo.')) return d['titulo'] ? String(d['titulo']) : null;
    if (accion === 'permiso.rechazar' && d['motivo']) return String(d['motivo']);
    return null;
  }
}
