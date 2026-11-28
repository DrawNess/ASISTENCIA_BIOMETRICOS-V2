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
import { RequisitosService } from './requisitos.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Lo que dice cada accion de la auditoria, en palabras, para el historial del kardex. */
const ACCIONES: Record<string, string> = {
  'empleado.cargo': 'Cambio de cargo',
  'empleado.editar': 'Cambio de área, sucursal o datos del empleado',
  'ficha.editar': 'RR.HH. editó la ficha',
  'ficha.actualizar_propia': 'Actualizó sus datos',
  'ficha.foto': 'Foto de perfil',
  'erp.traer_datos': 'Datos traídos del ERP',
  'erp.vincular': 'Vinculado con el ERP',
  'erp.ignorar': 'Marcado como "no va al ERP"',
  'erp.desvincular': 'Se quitó el vínculo con el ERP',
  'usuario.rol': 'Cambio de rol',
  'marca.crear_manual': 'Marca agregada a mano',
  'marca.borrar_manual': 'Marca borrada',
  'marca.elegir_rol': 'RR.HH. eligió qué es una marca',
  'marca.quitar_rol': 'RR.HH. devolvió una marca a lo automático',
  'permiso.crear_solicitado': 'Pidió un permiso',
  'permiso.crear_aprobado': 'RR.HH. cargó un permiso aprobado',
  // Hasta el 24-09-2026 (cceeb95) el permiso que pedia un jefe nacia aprobado por el jefe.
  'permiso.crear_aprobado_jefe': 'Pidió un permiso siendo jefe (pasó directo a RR.HH.)',
  'permiso.visto_bueno': 'Su sede dio el visto bueno a un permiso',
  'permiso.aprobar_jefe': 'Su jefe aprobó un permiso',
  'permiso.aprobar_rrhh': 'RR.HH. aprobó un permiso',
  'permiso.rechazar': 'Se rechazó un permiso',
  'permiso.rechazar_visto_bueno': 'Su sede no dio el visto bueno a un permiso',
  'permiso.rechazar_jefe': 'Su jefe rechazó un permiso',
  'permiso.rechazar_rrhh': 'RR.HH. rechazó un permiso',
  'permiso.confirmar': 'RR.HH. confirmó un permiso',
  'permiso.hoja_firmada': 'Se envió la hoja firmada de un permiso',
  'permiso.registrar': 'RR.HH. registró un permiso',
  'permiso.cancelar': 'Se canceló un permiso',
  'permiso.corregir': 'RR.HH. corrigió un permiso',
  'permiso.hoja_de_nuevo': 'Se pidió la hoja firmada de nuevo (RR.HH. corrigió el permiso confirmado)',
  'marca_fuera.habilitar': 'Puede marcar desde el celular',
  'marca_fuera.quitar': 'Ya no marca desde el celular',
  'marca_fuera.rechazar': 'Se rechazó una marca del celular',
  'celular.pedir': 'Pidió marcar desde otro celular',
  'celular.aprobar': 'RR.HH. aprobó su celular para marcar',
  'celular.rechazar': 'RR.HH. no aprobó un celular',
  'celular.dar_de_baja': 'Celular dado de baja',
  'requisito.marcar': 'Requisito documental marcado',
  'sueldo.ver': 'Consulta de su sueldo',
  'finiquito.ver': 'Consulta de su finiquito estimado',
};

/**
 * Kardex del trabajador (ADR-054): todo lo de una persona en una pagina,
 * para tomar decisiones. Junta lo que la app ya calcula, sin reglas nuevas:
 * la ficha y el organigrama, la asistencia con el motor de los reportes (del
 * periodo y mes por mes), las vacaciones, los permisos, los documentos
 * (tiene / no tiene), el vinculo con el ERP y el historial de la auditoria.
 * El sueldo no viene aca: lo pide aparte solo el admin (ADR-055).
 */
@Injectable()
export class KardexService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
    private readonly reportes: ReportesService,
    private readonly vacaciones: VacacionesService,
    private readonly requisitos: RequisitosService,
  ) {}

  async obtener(u: UsuarioSesion, empleadoId: number, desdeQ?: string, hastaQ?: string) {
    if (!tiene(u, 'kardex.ver')) throw new ForbiddenException('No tienes acceso al kardex');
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
        // Solo lo que la app guarda (ADR-055): ni carnet, ni contrato, ni salario, ni datos personales del ERP.
        ficha: {
          select: {
            nombres: true,
            apellidoPaterno: true,
            apellidoMaterno: true,
            fechaNacimiento: true,
            telefono: true,
            emailCorporativo: true,
            cargo: true,
            fechaIngreso: true,
            fotoUrl: true,
            // Sin ERP, el sueldo esta en la ficha de la app: sale solo para el admin.
            salarioBasico: true,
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
    const [total, porMes, vacaciones, permisos, requisitos, superior, aprobador, erp] = await Promise.all([
      this.reportes.construir(u.empresaId, desde, hasta, filtros),
      Promise.all(meses.map((x) => this.reportes.construir(u.empresaId, x.desde, x.hasta, filtros))),
      this.vacaciones.detalleDe(u.empresaId, empleadoId),
      db.permiso.findMany({
        where: {
          empresaId: u.empresaId,
          empleadoId,
          OR: [{ fechaHasta: { gte: new Date(`${desde}T00:00:00Z`) } }, { estado: { in: ['solicitado', 'aprobado_jefe'] } }],
        },
        select: { id: true, tipo: true, fechaDesde: true, fechaHasta: true, medioDia: true, mitad: true, horaDesde: true, horaHasta: true, minutos: true, estado: true, motivo: true, vistoBuenoUsuarioIds: true, vistoBuenoEn: true },
        orderBy: { fechaDesde: 'desc' },
        take: 60,
      }),
      this.requisitos.obtener(u, empleadoId).catch(() => null),
      this.areas.superiorInmediato(u.empresaId, empleadoId),
      this.areas.aprobadorDe(u.empresaId, empleadoId, e.usuario?.id ?? null),
      e.erpVinculo?.erpEmpleado && (await erpActivo(this.prisma, u.empresaId))
        ? { empleado: e.erpVinculo.erpEmpleado, nombre: e.erpVinculo.erpNombre }
        : null,
    ]);

    const resumen = total[0]?.resumen ?? null;
    const verSueldo = tiene(u, 'sueldos.ver');
    const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
    const salarioBasico = e.ficha?.salarioBasico ?? null;
    const f = e.ficha ? { ...e.ficha, salarioBasico: undefined } : null;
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
          }
        : null,
      antiguedad: antiguedad(iso(f?.fechaIngreso), hoy),
      // El sueldo lo ve solo el admin (ADR-055): con el ERP se lee al momento
      // (GET /empleados/:id/sueldo); sin el, es el de la ficha de la app.
      puedeVerSueldo: verSueldo,
      sueldoApp: verSueldo && !erp && salarioBasico !== null ? Number(salarioBasico) : null,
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
      permisos: permisos.map(({ vistoBuenoUsuarioIds, vistoBuenoEn, ...p }) => ({
        ...p,
        fechaDesde: iso(p.fechaDesde),
        fechaHasta: iso(p.fechaHasta),
        // Todavia en la sede: no llego al jefe (ADR-097).
        esperaVistoBueno: p.estado === 'solicitado' && vistoBuenoUsuarioIds.length > 0 && vistoBuenoEn === null,
      })),
      requisitos,
      historial: await this.historial(u.empresaId, empleadoId, e.usuario?.id ?? null),
    };
  }

  /**
   * Lo que paso con la persona segun la auditoria: ficha, cargo, rol, marcas
   * a mano, permisos, documentos y quien miro el sueldo.
   */
  private async historial(empresaId: number, empleadoId: number, usuarioId: number | null) {
    const permisoIds = (
      await this.prisma.client.permiso.findMany({ where: { empresaId, empleadoId }, select: { id: true } })
    ).map((p) => String(p.id));
    const id = String(empleadoId);
    const donde: Prisma.AuditoriaWhereInput[] = [
      { entidad: { in: ['empleado', 'empleado_ficha'] }, entidadId: id },
      { entidad: 'marcacion', despues: { path: ['empleadoId'], equals: empleadoId } },
    ];
    if (permisoIds.length) donde.push({ entidad: 'permiso', entidadId: { in: permisoIds } });
    // Del celular (ADR-066): las marcas rechazadas y los cambios de celular; las marcas en si no (serian muchas)
    donde.push({ entidad: 'marca_movil', accion: 'marca_fuera.rechazar', despues: { path: ['empleadoId'], equals: empleadoId } });
    if (usuarioId) {
      donde.push({ entidad: 'usuario', entidadId: String(usuarioId), accion: 'usuario.rol' });
      donde.push({ entidad: 'celular', accion: 'celular.pedir', usuarioId });
      donde.push({ entidad: 'celular', despues: { path: ['usuarioId'], equals: usuarioId } });
    }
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
    if (accion === 'marca_fuera.rechazar') return [d['fecha'], d['hora'], d['motivo']].filter(Boolean).map(String).join(' · ') || null;
    if (accion.startsWith('celular.')) return [d['nombre'], d['motivo']].filter(Boolean).map(String).join(' · ') || null;
    if (accion.startsWith('marca.')) return [d['fecha'], d['hora'], d['motivo']].filter(Boolean).map(String).join(' · ') || null;
    if (accion === 'requisito.marcar') return `${t(d['requisito'])}: ${t(d['estado'])}`;
    if (accion === 'permiso.rechazar' && d['motivo']) return String(d['motivo']);
    return null;
  }
}
