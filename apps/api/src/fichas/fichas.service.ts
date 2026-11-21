import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { tiene } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AreasService } from '../config/areas.service';
import { planillaDesdeErp } from '@asistencia/domain';
import { CAMPOS_SOLO_EN_EL_ERP, erpActivo } from '../integraciones/ajuste-erp';
import { ErpColaService } from '../integraciones/erp-cola.service';
import { ErpnextCliente } from '../integraciones/erpnext.cliente';
import { sincronizarNombre } from './nombre-formal';

export interface ContactoInput {
  orden?: number;
  nombre: string;
  parentesco?: string | null;
  telefono?: string | null;
  telefonoAlt?: string | null;
  direccion?: string | null;
  observacion?: string | null;
}

export interface FichaInput {
  nombres?: string | null;
  apellidoPaterno?: string | null;
  apellidoMaterno?: string | null;
  ci?: string | null;
  fechaNacimiento?: string | null;
  estadoCivil?: string | null;
  emailPersonal?: string | null;
  emailCorporativo?: string | null;
  telefono?: string | null;
  direccion?: string | null;
  direccionMaps?: string | null;
  cargo?: string | null;
  fechaIngreso?: string | null;
  tipoContrato?: string | null;
  genero?: 'femenino' | 'masculino' | 'otro' | null;
  /** Solo RRHH lo edita; el trabajador lo ve. */
  salarioBasico?: number | null;
  banco?: string | null;
  numeroCuenta?: string | null;
  titularCuenta?: string | null;
  contactos?: ContactoInput[];
}

/** Campos que el propio trabajador puede tocar de su ficha. */
const CAMPOS_DEL_TRABAJADOR = [
  'nombres',
  'apellidoPaterno',
  'apellidoMaterno',
  'ci',
  'fechaNacimiento',
  'estadoCivil',
  'genero',
  'emailPersonal',
  'telefono',
  'direccion',
  'direccionMaps',
  'banco',
  'numeroCuenta',
  'titularCuenta',
] as const;

/** En la auditoria, de estos datos solo queda que cambiaron, no su valor (ADR-055). */
const SENSIBLES = ['ci', 'salarioBasico', 'banco', 'numeroCuenta', 'titularCuenta'] as const;

/** El contacto: se edita en la app y se guarda tambien en el ERP (ADR-048). */
const CAMPOS_CONTACTO = ['telefono', 'emailPersonal', 'direccion', 'estadoCivil', 'contactos'] as const;

@Injectable()
export class FichasService {
  private readonly log = new Logger('Fichas');

  constructor(
    private readonly prisma: PrismaService,
    private readonly areas: AreasService,
    private readonly colaErp: ErpColaService,
    private readonly erp: ErpnextCliente,
  ) {}

  /** rrhh y admin ven cualquier ficha; el resto, solo la propia. */
  private puedeVer(u: UsuarioSesion, empleadoId: number): boolean {
    if (tiene(u, 'fichas.gestionar')) return true;
    return u.empleadoId === empleadoId;
  }

  async obtener(u: UsuarioSesion, empleadoId: number) {
    if (!this.puedeVer(u, empleadoId)) {
      throw new ForbiddenException('No tienes acceso a esta ficha');
    }
    const empleado = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: {
        id: true,
        pin: true,
        nombre: true,
        activo: true,
        observaciones: true,
        sucursal: { select: { codigo: true, nombre: true } },
        area: { select: { nombre: true, color: true } },
        ficha: { include: { contactos: { orderBy: { orden: 'asc' } } } },
        usuario: { select: { id: true } },
      },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    const erp = await this.vinculoErp(u.empresaId, empleadoId);
    const ficha = empleado.ficha ? { ...empleado.ficha } : null;
    if (ficha) {
      // Con la integracion, lo que vive solo en el ERP no sale de la app (ADR-055).
      if (erp) for (const c of erp.camposSoloErp) (ficha as Record<string, unknown>)[c] = null;
      // El salario: la persona el suyo y el admin; nadie mas (ADR-055).
      if (!this.puedeVerSueldo(u, empleadoId)) ficha.salarioBasico = null;
    }
    return {
      ...empleado,
      // Las observaciones son notas internas de RRHH: el trabajador no las ve.
      observaciones: tiene(u, 'fichas.gestionar') ? empleado.observaciones : null,
      // Con la integracion prendida, lo que vino del ERP se ve pero no se edita aca (ADR-047).
      erp,
      // Quien aprueba sus permisos: el primero de la cadena que tiene usuario (ADR-024).
      aprueba: this.areas.describirAprobador(
        await this.areas.aprobadorDe(u.empresaId, empleadoId, empleado.usuario?.id ?? null),
      ),
      // Si nunca se cargo, se devuelve vacia para que el formulario abra igual.
      ficha,
      puedeEditar: this.puedeEditar(u, empleadoId),
      // A quien reporta segun el organigrama (cadena de cargos o jefe del area).
      jefeDirecto: this.areas.describirSuperior(
        await this.areas.superiorInmediato(u.empresaId, empleadoId),
      ),
    };
  }

  private puedeEditar(u: UsuarioSesion, empleadoId: number): boolean {
    if (tiene(u, 'fichas.gestionar')) return true;
    return u.empleadoId === empleadoId;
  }

  async guardar(u: UsuarioSesion, empleadoId: number, input: FichaInput) {
    if (!this.puedeEditar(u, empleadoId)) {
      throw new ForbiddenException('No puedes editar esta ficha');
    }
    const empleado = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: { id: true },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');

    const esStaff = tiene(u, 'fichas.gestionar');
    // El trabajador actualiza sus datos personales; lo laboral es de RRHH.
    const datos: FichaInput = { ...(esStaff ? input : this.soloCamposPropios(input)) };
    // Lo que vino del ERP no se pisa desde aca: manda el ERP (ADR-047). Y lo que
    // vive solo en el ERP no se carga en la app (ADR-055).
    const vinculo = await this.vinculoErp(u.empresaId, empleadoId);
    for (const campo of [...(vinculo?.camposBloqueados ?? []), ...(vinculo?.camposSoloErp ?? [])]) {
      delete (datos as Record<string, unknown>)[campo];
    }
    // El salario lo carga solo el admin (ADR-055).
    if (!tiene(u, 'sueldos.ver')) delete datos.salarioBasico;

    const fecha = (v?: string | null): Date | null | undefined =>
      v === undefined ? undefined : v ? new Date(`${v}T00:00:00Z`) : null;

    const campos = {
      nombres: datos.nombres,
      apellidoPaterno: datos.apellidoPaterno,
      apellidoMaterno: datos.apellidoMaterno,
      ci: datos.ci,
      fechaNacimiento: fecha(datos.fechaNacimiento),
      estadoCivil: datos.estadoCivil,
      emailPersonal: datos.emailPersonal,
      emailCorporativo: datos.emailCorporativo,
      telefono: datos.telefono,
      direccion: datos.direccion,
      direccionMaps: datos.direccionMaps,
      cargo: datos.cargo,
      fechaIngreso: fecha(datos.fechaIngreso),
      tipoContrato: datos.tipoContrato,
      genero: datos.genero,
      salarioBasico: datos.salarioBasico,
      banco: datos.banco,
      numeroCuenta: datos.numeroCuenta,
      titularCuenta: datos.titularCuenta,
      actualizadoPorId: u.id,
    };

    const ficha = await this.prisma.client.$transaction(async (tx) => {
      const guardada = await tx.empleadoFicha.upsert({
        where: { empleadoId },
        create: { empleadoId, ...campos },
        update: campos,
      });
      // El empleado y su cuenta se llaman como la ficha (ADR-088).
      await sincronizarNombre(tx, empleadoId);
      if (datos.contactos) {
        await tx.contactoEmergencia.deleteMany({ where: { empleadoId } });
        for (const [i, c] of datos.contactos.filter((c) => c.nombre?.trim()).entries()) {
          await tx.contactoEmergencia.create({
            data: {
              empleadoId,
              orden: c.orden ?? i + 1,
              nombre: c.nombre.trim(),
              parentesco: c.parentesco ?? null,
              telefono: c.telefono ?? null,
              telefonoAlt: c.telefonoAlt ?? null,
              direccion: c.direccion ?? null,
              observacion: c.observacion ?? null,
            },
          });
        }
      }
      return guardada;
    });

    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion: esStaff ? 'ficha.editar' : 'ficha.actualizar_propia',
        entidad: 'empleado_ficha',
        entidadId: String(empleadoId),
        // De lo sensible queda que cambio, no su valor (ADR-055).
        despues: JSON.parse(
          JSON.stringify(
            Object.fromEntries(
              Object.entries(campos).map(([k, v]) =>
                (SENSIBLES as readonly string[]).includes(k) && v !== undefined ? [k, '(cambiado)'] : [k, v],
              ),
            ),
          ),
        ),
      },
    });

    // El cargo lleva al area (organigrama): si RRHH pone un cargo del catalogo
    // y la persona todavia no tiene area, va al area de ese cargo. Queda auditado.
    let areaAsignada: { id: number; nombre: string } | null = null;
    const cargoNuevo = typeof datos.cargo === 'string' ? datos.cargo.trim() : '';
    if (esStaff && cargoNuevo) {
      const def = (await this.areas.cargos(u.empresaId)).find(
        (c) => c.nombre.toLowerCase() === cargoNuevo.toLowerCase(),
      );
      const emp = await this.prisma.client.empleado.findUnique({
        where: { id: empleadoId },
        select: { areaId: true },
      });
      if (def?.areaId && emp?.areaId === null) {
        const area = await this.prisma.client.area.findFirst({
          where: { id: def.areaId, empresaId: u.empresaId },
          select: { id: true, nombre: true },
        });
        if (area) {
          await this.prisma.client.empleado.update({ where: { id: empleadoId }, data: { areaId: area.id } });
          await this.prisma.client.auditoria.create({
            data: {
              empresaId: u.empresaId,
              usuarioId: u.id,
              accion: 'empleado.editar',
              entidad: 'empleado',
              entidadId: String(empleadoId),
              antes: { areaId: null },
              despues: { areaId: area.id, motivo: `cargo ${def.nombre}` },
            },
          });
          areaAsignada = area;
        }
      }
    }
    // El cargo cambia la cadena de mando: los roles la siguen (ADR-024).
    if (esStaff) await this.areas.sincronizarRoles(u.empresaId, u.id);

    // Con la integracion prendida, el contacto va tambien al ERP (por la cola:
    // guardar no espera al ERP ni falla si no responde).
    if (CAMPOS_CONTACTO.some((c) => datos[c] !== undefined)) {
      await this.colaErp.encolarContacto(u.empresaId, empleadoId).catch((e: Error) => {
        this.log.warn(`No se pudo anotar el contacto de ${empleadoId} para el ERP: ${e.message}`);
      });
    }
    return { ...ficha, areaAsignada };
  }

  /**
   * El vinculo de la ficha con el ERP, si la integracion esta prendida: a que
   * empleado del ERP corresponde y que campos vinieron de alla.
   */
  async vinculoErp(empresaId: number, empleadoId: number) {
    const [activa, v] = await Promise.all([
      erpActivo(this.prisma, empresaId),
      this.prisma.client.erpVinculo.findUnique({ where: { empleadoId } }),
    ]);
    if (!activa || !v?.erpEmpleado) return null;
    return {
      empleado: v.erpEmpleado,
      nombre: v.erpNombre,
      camposBloqueados: v.camposErp,
      datosTraidos: v.datosTraidos,
      // Lo que vive solo en el ERP: la app no lo muestra ni lo acepta (ADR-055).
      // Lo que el canal de personas trae (el carnet) si se muestra, con candado.
      camposSoloErp: CAMPOS_SOLO_EN_EL_ERP.filter((c) => !v.camposErp.includes(c)) as string[],
      // Del canal de personas (2026-11-21): su unidad del ERP y su puesto del organigrama.
      unidad: v.unidad,
      puesto: v.puesto,
    };
  }

  /** El salario lo ve solo el admin (`sueldos.ver`, que no se delega), también el suyo (ADR-082). */
  private puedeVerSueldo(u: UsuarioSesion, _empleadoId: number): boolean {
    return tiene(u, 'sueldos.ver');
  }

  /**
   * Sueldo y aportes del ERP, leidos al momento y sin guardarse (ADR-055). Los
   * ve la propia persona y el admin; si lo mira otro (el admin), queda en la
   * auditoria quien miro el sueldo de quien.
   */
  async sueldo(u: UsuarioSesion, empleadoId: number) {
    if (!this.puedeVerSueldo(u, empleadoId)) throw new ForbiddenException('El sueldo lo ve el admin');
    const e = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: { id: true },
    });
    if (!e) throw new NotFoundException('Empleado no encontrado');
    const v = await this.vinculoErp(u.empresaId, empleadoId);
    if (!v) return { disponible: false as const, motivo: 'Sin integracion con el ERP o sin vinculo' };
    // El historial de pagos (las boletas) va aparte: si falla, el sueldo se muestra igual.
    const [fila, boletas] = await Promise.all([
      this.erp.planillaDe(v.empleado),
      this.erp.historialBoletas(v.empleado).catch((e: Error) => ({ error: e.message })),
    ]);
    if (!fila) return { disponible: false as const, motivo: 'El empleado ya no esta en el ERP' };
    if (u.empleadoId !== empleadoId) {
      await this.prisma.client.auditoria.create({
        data: {
          empresaId: u.empresaId,
          usuarioId: u.id,
          accion: 'sueldo.ver',
          entidad: 'empleado',
          entidadId: String(empleadoId),
          despues: { erpEmpleado: v.empleado },
        },
      });
    }
    return {
      disponible: true as const,
      empleado: v.empleado,
      planilla: planillaDesdeErp(fila),
      historial: Array.isArray(boletas)
        ? {
            ok: true as const,
            boletas: boletas.map((b) => ({
              boleta: b.name,
              desde: b.start_date,
              hasta: b.end_date,
              pagada: b.posting_date,
              totalGanado: Number(b.gross_pay ?? 0),
              descuentos: Number(b.total_deduction ?? 0),
              liquido: Number(b.net_pay ?? 0),
            })),
          }
        : { ok: false as const, motivo: boletas.error },
    };
  }

  private soloCamposPropios(input: FichaInput): FichaInput {
    const salida: FichaInput = {};
    for (const campo of CAMPOS_DEL_TRABAJADOR) {
      if (input[campo] !== undefined) {
        (salida[campo] as unknown) = input[campo];
      }
    }
    // Sus contactos de emergencia si los puede mantener al dia.
    if (input.contactos) salida.contactos = input.contactos;
    return salida;
  }

  /**
   * Ficha del empleado vinculado al usuario logueado. Que una cuenta de staff
   * no tenga empleado no es un error: es un estado normal del sistema, asi que
   * se responde 200 avisando, y no un 404 que ensucia la consola.
   */
  async mia(u: UsuarioSesion) {
    if (!u.empleadoId) return { vinculado: false as const };
    return { vinculado: true as const, ...(await this.obtener(u, u.empleadoId)) };
  }

  // ---------- foto de perfil corporativa ----------

  /**
   * Sube o reemplaza la foto (la propia, o cualquiera si gestiona fichas).
   * La web la manda ya recortada en cuadrado y achicada; aca se valida el
   * formato y el peso. La ficha queda con la ruta para mostrarla.
   */
  async subirFoto(u: UsuarioSesion, empleadoId: number, foto: { mime: string; base64: string }) {
    if (!this.puedeEditar(u, empleadoId)) throw new ForbiddenException('No puedes cambiar esta foto');
    await this.fotoNoEsDelErp(u.empresaId, empleadoId);
    await this.empleadoDeLaEmpresa(u, empleadoId);
    if (!MIMES_FOTO.has(foto.mime)) throw new BadRequestException('La foto tiene que ser JPG, PNG o WebP');
    const datos = Buffer.from(foto.base64, 'base64');
    if (datos.length === 0 || datos.length > MAX_FOTO_BYTES) {
      throw new BadRequestException('La foto puede pesar hasta 2 MB');
    }
    const fotoUrl = `/api/v1/empleados/${empleadoId}/foto?v=${Date.now()}`;
    await this.prisma.client.$transaction([
      this.prisma.client.empleadoFoto.upsert({
        where: { empleadoId },
        create: { empleadoId, mime: foto.mime, datos },
        update: { mime: foto.mime, datos },
      }),
      this.prisma.client.empleadoFicha.upsert({
        where: { empleadoId },
        create: { empleadoId, fotoUrl },
        update: { fotoUrl },
      }),
    ]);
    await this.auditarFoto(u, empleadoId, 'subir', datos.length);
    return { fotoUrl };
  }

  /** La foto que vino del ERP se cambia alla (canal de personas, 2026-11-21). */
  private async fotoNoEsDelErp(empresaId: number, empleadoId: number): Promise<void> {
    const v = await this.vinculoErp(empresaId, empleadoId);
    if (v?.camposBloqueados.includes('foto')) {
      throw new BadRequestException(`La foto viene del ERP (${v.empleado}): se cambia allá y llega sola a la app`);
    }
  }

  async quitarFoto(u: UsuarioSesion, empleadoId: number) {
    if (!this.puedeEditar(u, empleadoId)) throw new ForbiddenException('No puedes cambiar esta foto');
    await this.fotoNoEsDelErp(u.empresaId, empleadoId);
    await this.empleadoDeLaEmpresa(u, empleadoId);
    await this.prisma.client.$transaction([
      this.prisma.client.empleadoFoto.deleteMany({ where: { empleadoId } }),
      this.prisma.client.empleadoFicha.updateMany({ where: { empleadoId }, data: { fotoUrl: null } }),
    ]);
    await this.auditarFoto(u, empleadoId, 'quitar', 0);
    return { fotoUrl: null };
  }

  /** La foto la ve cualquiera de la empresa: es la foto corporativa, como en un organigrama. */
  async foto(u: UsuarioSesion, empleadoId: number) {
    const foto = await this.prisma.client.empleadoFoto.findFirst({
      where: { empleadoId, empleado: { empresaId: u.empresaId } },
      select: { mime: true, datos: true },
    });
    if (!foto) throw new NotFoundException('Sin foto');
    return foto;
  }

  private async empleadoDeLaEmpresa(u: UsuarioSesion, empleadoId: number): Promise<void> {
    const e = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId: u.empresaId },
      select: { id: true },
    });
    if (!e) throw new NotFoundException('Empleado no encontrado');
  }

  private async auditarFoto(u: UsuarioSesion, empleadoId: number, accion: 'subir' | 'quitar', bytes: number) {
    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion: 'ficha.foto',
        entidad: 'empleado',
        entidadId: String(empleadoId),
        despues: { accion, bytes, propia: u.empleadoId === empleadoId },
      },
    });
  }
}

const MIMES_FOTO = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FOTO_BYTES = 2 * 1024 * 1024;
