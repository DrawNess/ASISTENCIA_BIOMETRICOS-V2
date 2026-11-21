import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { Prisma } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from './areas.service';
import { exigirAjustesEnLaApp, feriadosDeLaEmpresa, vistaAjustes } from '../integraciones/ajustes-copia';

export interface FeriadoInput {
  fecha: string;
  nombre: string;
  recargo?: number;
}

export interface ToleranciaInput {
  ambito: 'empresa' | 'sucursal' | 'empleado';
  sucursalId?: number | null;
  empleadoId?: number | null;
  vigenteDesde?: string | null;
  vigenteHasta?: string | null;
  entradaMin: number;
  almuerzoMin: number;
  ventanaEntradaMin: number;
  ventanaAlmuerzoMin: number;
  ventanaSalidaMin: number;
}

function fecha(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

@Injectable()
export class ConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
  ) {}

  // ---------- Ajustes que se configuran en el ERP (ADR-116) ----------

  /** Lo que rige segun el ERP: horarios, tolerancia, feriados y reglas, para verlos en Configuracion. */
  ajustesErp(empresaId: number) {
    return vistaAjustes(this.prisma, empresaId);
  }

  // ---------- Feriados ----------

  /**
   * Los feriados que rigen: con los ajustes del ERP prendidos, solo los del ERP (la tabla de
   * la app queda guardada, sin usarse, por si se vuelve a apagar); si no, los de la app.
   */
  async feriados(empresaId: number) {
    const filas = await feriadosDeLaEmpresa(this.prisma, empresaId);
    return filas.map((f) => ({ ...f, origen: typeof f.id === 'string' ? ('erp' as const) : ('app' as const) }));
  }

  async crearFeriado(u: UsuarioSesion, input: FeriadoInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los feriados');
    try {
      const feriado = await this.prisma.client.feriado.create({
        data: {
          empresaId: u.empresaId,
          fecha: fecha(input.fecha),
          nombre: input.nombre,
          recargo: input.recargo ?? 2.0,
        },
      });
      await this.auditar(u, 'feriado.crear', 'feriado', feriado.id, null, feriado);
      return feriado;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new BadRequestException('Ya existe un feriado en esa fecha');
      }
      throw e;
    }
  }

  async editarFeriado(u: UsuarioSesion, id: number, input: Partial<FeriadoInput>) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los feriados');
    const previo = await this.prisma.client.feriado.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    const feriado = await this.prisma.client.feriado.update({
      where: { id },
      data: {
        nombre: input.nombre,
        recargo: input.recargo,
        ...(input.fecha ? { fecha: fecha(input.fecha) } : {}),
      },
    });
    await this.auditar(u, 'feriado.editar', 'feriado', id, previo, feriado);
    return feriado;
  }

  async borrarFeriado(u: UsuarioSesion, id: number) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Los feriados');
    const previo = await this.prisma.client.feriado.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    await this.prisma.client.feriado.delete({ where: { id } });
    await this.auditar(u, 'feriado.borrar', 'feriado', id, previo, null);
    return { ok: true };
  }

  // ---------- Tolerancias ----------

  tolerancias(empresaId: number) {
    return this.prisma.client.reglaTolerancia.findMany({
      where: { empresaId },
      include: {
        sucursal: { select: { codigo: true, nombre: true } },
        empleado: { select: { nombre: true, pin: true } },
      },
      orderBy: { id: 'asc' },
    });
  }

  async crearTolerancia(u: UsuarioSesion, input: ToleranciaInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Las tolerancias');
    this.validarAmbito(input);
    await this.prisma.exigirDeLaEmpresa(u.empresaId, {
      sucursalId: input.ambito === 'sucursal' ? input.sucursalId : null,
      empleadoId: input.ambito === 'empleado' ? input.empleadoId : null,
    });
    const regla = await this.prisma.client.reglaTolerancia.create({
      data: this.datosTolerancia(u.empresaId, input),
    });
    await this.auditar(u, 'tolerancia.crear', 'regla_tolerancia', regla.id, null, regla);
    return regla;
  }

  async editarTolerancia(u: UsuarioSesion, id: number, input: ToleranciaInput) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Las tolerancias');
    this.validarAmbito(input);
    await this.prisma.exigirDeLaEmpresa(u.empresaId, {
      sucursalId: input.ambito === 'sucursal' ? input.sucursalId : null,
      empleadoId: input.ambito === 'empleado' ? input.empleadoId : null,
    });
    const previo = await this.prisma.client.reglaTolerancia.findFirst({
      where: { id, empresaId: u.empresaId },
    });
    if (!previo) throw new NotFoundException();
    const regla = await this.prisma.client.reglaTolerancia.update({
      where: { id },
      data: this.datosTolerancia(u.empresaId, input),
    });
    await this.auditar(u, 'tolerancia.editar', 'regla_tolerancia', id, previo, regla);
    return regla;
  }

  async borrarTolerancia(u: UsuarioSesion, id: number) {
    await exigirAjustesEnLaApp(this.prisma, u.empresaId, 'Las tolerancias');
    const previo = await this.prisma.client.reglaTolerancia.findFirst({
      where: { id, empresaId: u.empresaId, ambito: { not: 'empresa' } },
    });
    if (!previo) {
      throw new BadRequestException('No se puede borrar la tolerancia base de la empresa');
    }
    await this.prisma.client.reglaTolerancia.delete({ where: { id } });
    await this.auditar(u, 'tolerancia.borrar', 'regla_tolerancia', id, previo, null);
    return { ok: true };
  }

  // ---------- Organigrama (ADR-024) ----------

  /**
   * El organigrama por cargos, como el oficial (ADR-024): cada cargo del
   * catalogo con quien lo ocupa, a que cargo reporta, su nivel y su area (el
   * color). La gente con un cargo fuera del catalogo y la gente sin cargo
   * tambien se lista, para que se pueda arrastrar a su lugar. Por persona va
   * su jefe directo y quien le aprueba los permisos.
   */
  async flujoPermisos(empresaId: number) {
    const db = this.prisma.client;
    const [areas, rrhh, empresa, jefesArea, personas, catalogo, jefesDirectos, supervisores, sinUsuarioConGente, aprobadores] =
      await Promise.all([
        db.area.findMany({
          where: { empresaId },
          select: { id: true, nombre: true, color: true },
          orderBy: { nombre: 'asc' },
        }),
        // RR.HH. es el rol RRHH, no los admin (2026-10-30); sin nadie con ese rol, los admin.
        db.usuario
          .count({ where: { empresaId, activo: true, rol: 'rrhh' } })
          .then((n) =>
            db.usuario.findMany({
              where: { empresaId, activo: true, rol: n > 0 ? 'rrhh' : 'admin' },
              select: { id: true, nombreCompleto: true, email: true, rol: true, empleadoId: true },
              orderBy: { id: 'asc' },
            }),
          ),
        db.empresa.findUnique({ where: { id: empresaId }, select: { nombre: true } }),
        // Todos con rol "jefe de area": se cruzan con quienes de verdad tienen gente a cargo.
        db.usuario.findMany({
          where: { empresaId, activo: true, rol: 'jefe_area' },
          select: { id: true, nombreCompleto: true, email: true },
          orderBy: { nombreCompleto: 'asc' },
        }),
        db.empleado.findMany({
          where: { empresaId, activo: true },
          select: {
            id: true,
            nombre: true,
            pin: true,
            areaId: true,
            sucursal: { select: { codigo: true } },
            ficha: { select: { cargo: true, fotoUrl: true } },
            usuario: { select: { id: true } },
          },
          orderBy: { nombre: 'asc' },
        }),
        this.areas.cargos(empresaId),
        this.areas.superioresInmediatos(empresaId),
        this.areas.supervisores(empresaId),
        this.areas.jefesDirectosSinUsuario(empresaId),
        this.areas.aprobadoresPorEmpleado(empresaId),
      ]);
    const areaDe = new Map(areas.map((a) => [a.id, a]));
    const clave = (x: string) => x.trim().toLowerCase();
    const cargoDeUsuario = new Map<number, string | null>();
    const fotoDeUsuario = new Map<number, string | null>();
    for (const e of personas) {
      if (!e.usuario) continue;
      cargoDeUsuario.set(e.usuario.id, e.ficha?.cargo?.trim() || null);
      fotoDeUsuario.set(e.usuario.id, e.ficha?.fotoUrl ?? null);
    }
    const personaDe = (e: (typeof personas)[number]) => ({
      id: e.id,
      nombre: e.nombre,
      pin: e.pin,
      sucursal: e.sucursal.codigo,
      areaId: e.areaId,
      areaNombre: e.areaId !== null ? (areaDe.get(e.areaId)?.nombre ?? null) : null,
      usuarioId: e.usuario?.id ?? null,
      fotoUrl: e.ficha?.fotoUrl ?? null,
      jefeDirecto: this.areas.describirSuperior(jefesDirectos.get(e.id) ?? null),
      aprueba: this.areas.describirAprobador(aprobadores.get(e.id) ?? null),
    });
    type Persona = ReturnType<typeof personaDe>;
    // La gente agrupada por su cargo; sin cargo aparte.
    const porCargo = new Map<string, Persona[]>();
    const nombreReal = new Map<string, string>();
    const sinCargo: Persona[] = [];
    for (const e of personas) {
      const cargo = e.ficha?.cargo?.trim() ?? '';
      if (!cargo) {
        sinCargo.push(personaDe(e));
        continue;
      }
      porCargo.set(clave(cargo), [...(porCargo.get(clave(cargo)) ?? []), personaDe(e)]);
      nombreReal.set(clave(cargo), cargo);
    }
    const cargos = catalogo.map((c) => {
      const gente = porCargo.get(clave(c.nombre)) ?? [];
      porCargo.delete(clave(c.nombre));
      const area = c.areaId !== null ? areaDe.get(c.areaId) : undefined;
      return {
        nombre: c.nombre,
        areaId: c.areaId,
        areaNombre: area?.nombre ?? null,
        color: area?.color ?? null,
        jefatura: c.jefatura,
        reportaA: c.reportaA,
        nivel: c.nivel,
        relacion: c.relacion,
        vistoBuenoDe: c.vistoBuenoDe,
        avisarA: c.avisarA,
        enCatalogo: true,
        vacante: gente.length === 0,
        personas: gente,
      };
    });
    // Cargos que tiene la gente pero no estan en el catalogo: se dibujan igual, marcados.
    for (const [k, gente] of porCargo) {
      const area = gente[0]!.areaId !== null ? areaDe.get(gente[0]!.areaId!) : undefined;
      cargos.push({
        nombre: nombreReal.get(k)!,
        areaId: area?.id ?? null,
        areaNombre: area?.nombre ?? null,
        color: area?.color ?? null,
        jefatura: false,
        reportaA: null,
        nivel: null,
        relacion: 'jerarquica',
        vistoBuenoDe: null,
        avisarA: [],
        enCatalogo: false,
        vacante: false,
        personas: gente,
      });
    }
    return {
      empresa: empresa?.nombre ?? '',
      rrhh: rrhh.map((r) => ({ ...r, cargo: cargoDeUsuario.get(r.id) ?? null, fotoUrl: fotoDeUsuario.get(r.id) ?? null })),
      areas,
      cargos,
      sinCargo,
      // Con rol de jefe pero sin nadie a cargo (se corrige solo al proximo cambio del organigrama).
      rolJefeSinGente: jefesArea.filter((j) => !supervisores.has(j.id)),
      // Tienen gente abajo pero no tienen usuario: sus permisos suben al siguiente escalon.
      sinUsuarioConGente,
    };
  }

  /**
   * Renombra un cargo en el catalogo y en las fichas de quienes lo tienen, y
   * corrige a quien "reporta a" el. Sin esto, renombrar dejaba a la gente
   * fuera de la cadena con el nombre viejo.
   */
  async renombrarCargo(u: UsuarioSesion, de: string, a: string) {
    const clave = (x: string) => x.trim().toLowerCase();
    const nuevo = a.trim();
    if (!nuevo) throw new BadRequestException('El nombre no puede quedar vacio');
    if ((await this.areas.origenCargos(u.empresaId)).erp) {
      throw new BadRequestException('Los cargos vienen del organigrama del ERP: se renombran allá');
    }
    const lista = await this.areas.cargos(u.empresaId);
    const idx = lista.findIndex((c) => clave(c.nombre) === clave(de));
    if (idx < 0) throw new NotFoundException('Ese cargo no esta en el catalogo');
    if (lista.some((c, i) => i !== idx && clave(c.nombre) === clave(nuevo))) {
      throw new BadRequestException('Ya existe un cargo con ese nombre');
    }
    await this.areas.guardarCargos(
      u.empresaId,
      lista.map((c, i) => ({
        ...c,
        nombre: i === idx ? nuevo : c.nombre,
        reportaA: c.reportaA && clave(c.reportaA) === clave(de) ? nuevo : c.reportaA,
        vistoBuenoDe: c.vistoBuenoDe && clave(c.vistoBuenoDe) === clave(de) ? nuevo : c.vistoBuenoDe,
        avisarA: c.avisarA.map((n) => (clave(n) === clave(de) ? nuevo : n)),
      })),
    );
    const fichas = await this.prisma.client.empleadoFicha.updateMany({
      where: { cargo: { equals: de.trim(), mode: 'insensitive' }, empleado: { empresaId: u.empresaId } },
      data: { cargo: nuevo, actualizadoPorId: u.id },
    });
    await this.auditar(u, 'cargo.renombrar', 'cargo', 0, { nombre: de }, { nombre: nuevo, fichas: fichas.count });
    return { ok: true, nombre: nuevo, fichas: fichas.count };
  }

  /** Guarda los modulos de la agenda (ajuste 'agenda'); hoy solo el interruptor de citas. */
  async guardarAgenda(u: UsuarioSesion, citas: boolean) {
    const previo = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: 'agenda' } },
    });
    const valor = { ...((previo?.valor ?? {}) as Record<string, unknown>), citas };
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: 'agenda' } },
      create: { empresaId: u.empresaId, clave: 'agenda', valor },
      update: { valor },
    });
    await this.auditar(u, 'agenda.config', 'ajuste', 0, previo?.valor ?? null, valor);
    return { citas };
  }

  /** Usuarios activos de la empresa: para elegir suplentes de un cargo. */
  usuariosElegibles(empresaId: number) {
    return this.prisma.client.usuario.findMany({
      where: { empresaId, activo: true },
      select: { id: true, nombreCompleto: true, email: true, rol: true },
      orderBy: [{ nombreCompleto: 'asc' }, { email: 'asc' }],
    });
  }

  // ---------- helpers ----------

  private validarAmbito(input: ToleranciaInput): void {
    if (input.ambito === 'sucursal' && !input.sucursalId) {
      throw new BadRequestException('Elige la sucursal para esta tolerancia');
    }
    if (input.ambito === 'empleado' && !input.empleadoId) {
      throw new BadRequestException('Elige el empleado para esta tolerancia');
    }
  }

  private datosTolerancia(empresaId: number, input: ToleranciaInput) {
    return {
      empresaId,
      ambito: input.ambito,
      sucursalId: input.ambito === 'sucursal' ? input.sucursalId : null,
      empleadoId: input.ambito === 'empleado' ? input.empleadoId : null,
      vigenteDesde: input.vigenteDesde ? fecha(input.vigenteDesde) : null,
      vigenteHasta: input.vigenteHasta ? fecha(input.vigenteHasta) : null,
      entradaMin: input.entradaMin,
      almuerzoMin: input.almuerzoMin,
      ventanaEntradaMin: input.ventanaEntradaMin,
      ventanaAlmuerzoMin: input.ventanaAlmuerzoMin,
      ventanaSalidaMin: input.ventanaSalidaMin,
    };
  }

  private auditar(
    u: UsuarioSesion,
    accion: string,
    entidad: string,
    id: number,
    antes: unknown,
    despues: unknown,
  ) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad,
        entidadId: String(id),
        antes: antes ? JSON.parse(JSON.stringify(antes)) : undefined,
        despues: despues ? JSON.parse(JSON.stringify(despues)) : undefined,
      },
    });
  }
}
