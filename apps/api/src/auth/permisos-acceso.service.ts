import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { guardarSinLasDelErp, mezclarPermisos, personasAUsuarios, type JuegoPermisos, type PermisosAppErp } from '@asistencia/domain';
import {
  CLAVES_PERMISO,
  FIJOS_ADMIN,
  PERMISOS,
  PERMISOS_DEL_ERP,
  PERMISOS_POR_ROL,
  ROLES,
  esPermisoClave,
  permisosEfectivos,
  type AjustesPermisos,
  type PermisoClave,
  type Rol,
  type UsuarioSesion,
} from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ajustesDesdeErp, leerCopiaAjustes } from '../integraciones/ajustes-copia';

const CLAVE_AJUSTE = 'permisos';
const CACHE_MS = 10_000;
const GOBERNADAS: ReadonlySet<string> = new Set(PERMISOS_DEL_ERP);
const DONDE_EN_EL_ERP = 'Configuración de Recursos Humanos → Permisos de la app de asistencia';

/**
 * Permisos por rol y por usuario (ADR-029). Los ajustes viven en el ajuste
 * 'permisos' de la empresa y se leen en cada request (con cache corta), asi
 * un cambio del admin aplica al instante sin cerrar sesion.
 *
 * Con los ajustes de la integracion prendidos y un ERP que define los permisos
 * (ADR-119), de Personal, Equipo y Toda la empresa vale lo del ERP; el grupo
 * Sistema y lo que tiene candado siguen saliendo de aca. Sin integracion, con
 * la casilla apagada o si el ERP no los manda, rige lo de la app como siempre.
 */
@Injectable()
export class PermisosAccesoService {
  private readonly cache = new Map<number, { valor: AjustesPermisos; hasta: number }>();

  constructor(private readonly prisma: PrismaService) {}

  /** Los ajustes que rigen: los de la app, o los de la app con lo que define el ERP encima. */
  async ajustes(empresaId: number): Promise<AjustesPermisos> {
    const hit = this.cache.get(empresaId);
    if (hit && hit.hasta > Date.now()) return hit.valor;
    const [propios, erp] = await Promise.all([this.propios(empresaId), this.delErp(empresaId)]);
    const valor = erp ? limpiar(mezclarPermisos(propios, { roles: erp.roles, usuarios: await this.usuariosDelErp(empresaId, erp) }, GOBERNADAS)) : propios;
    this.cache.set(empresaId, { valor, hasta: Date.now() + CACHE_MS });
    return valor;
  }

  /** Lo que la empresa guardo en la app, sin lo del ERP. */
  private async propios(empresaId: number): Promise<AjustesPermisos> {
    const fila = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId, clave: CLAVE_AJUSTE } },
    });
    return limpiar(fila?.valor);
  }

  /** Los permisos que hoy define el ERP para esta empresa; null = rigen los de la app. */
  private async delErp(empresaId: number): Promise<PermisosAppErp | null> {
    if (!(await ajustesDesdeErp(this.prisma, empresaId))) return null;
    return (await leerCopiaAjustes(this.prisma, empresaId))?.ajustes.permisosApp ?? null;
  }

  /** El ERP define los permisos de esta empresa (ADR-119). */
  async rigeElErp(empresaId: number): Promise<boolean> {
    return (await this.delErp(empresaId)) !== null;
  }

  /** Las excepciones por persona del ERP, llevadas a las cuentas de la app de cada una. */
  private async usuariosDelErp(empresaId: number, erp: PermisosAppErp): Promise<JuegoPermisos['usuarios']> {
    const codigos = Object.keys(erp.personas);
    if (codigos.length === 0) return {};
    const cuentas = await this.prisma.client.usuario.findMany({
      where: {
        empresaId,
        activo: true,
        OR: [{ erpEmpleado: { in: codigos } }, { empleado: { erpVinculo: { erpEmpleado: { in: codigos } } } }],
      },
      select: { id: true, erpEmpleado: true, empleado: { select: { erpVinculo: { select: { erpEmpleado: true } } } } },
    });
    const porCodigo = new Map<string, number[]>();
    for (const c of cuentas) {
      const codigo = c.empleado?.erpVinculo?.erpEmpleado ?? c.erpEmpleado;
      if (codigo) porCodigo.set(codigo, [...(porCodigo.get(codigo) ?? []), c.id]);
    }
    return personasAUsuarios(erp.personas, (codigo) => porCodigo.get(codigo) ?? []);
  }

  invalidar(empresaId: number): void {
    this.cache.delete(empresaId);
  }

  async efectivos(u: { id: number; empresaId: number; rol: Rol; canEditMarks: boolean }): Promise<string[]> {
    return permisosEfectivos(u, await this.ajustes(u.empresaId));
  }

  /**
   * Prende o apaga un solo permiso de una persona sin tocar el resto de los
   * ajustes (RRHH con "Marcar fuera de la oficina", ADR-066). Si queda igual
   * que lo de su rol, la excepcion se borra. La auditoria la deja quien llama.
   */
  async fijarDeUsuario(
    usuario: { id: number; empresaId: number; rol: Rol; canEditMarks: boolean },
    clave: PermisoClave,
    valor: boolean,
  ): Promise<void> {
    if (GOBERNADAS.has(clave) && (await this.rigeElErp(usuario.empresaId))) {
      throw new ConflictException(`Los permisos de la app se definen en el ERP (${DONDE_EN_EL_ERP}): acá son de solo lectura`);
    }
    const nuevo: AjustesPermisos = JSON.parse(JSON.stringify(await this.propios(usuario.empresaId)));
    const id = String(usuario.id);
    const propios = { ...(nuevo.usuarios[id] ?? {}) };
    delete propios[clave];
    const comoSuRol = permisosEfectivos(usuario, { roles: nuevo.roles, usuarios: {} }).includes(clave);
    if (valor !== comoSuRol) propios[clave] = valor;
    if (Object.keys(propios).length) nuevo.usuarios[id] = propios;
    else delete nuevo.usuarios[id];
    const valorJson = JSON.parse(JSON.stringify(nuevo));
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId: usuario.empresaId, clave: CLAVE_AJUSTE } },
      create: { empresaId: usuario.empresaId, clave: CLAVE_AJUSTE, valor: valorJson },
      update: { valor: valorJson },
    });
    this.invalidar(usuario.empresaId);
  }

  /** Lo que ve la pantalla del admin: catalogo, fabrica, ajustes y la gente para excepciones. */
  async panel(empresaId: number) {
    this.invalidar(empresaId);
    const [ajustes, rige, usuarios] = await Promise.all([
      this.ajustes(empresaId),
      this.rigeElErp(empresaId),
      this.prisma.client.usuario.findMany({
        where: { empresaId, activo: true },
        select: { id: true, nombreCompleto: true, email: true, rol: true, canEditMarks: true },
        orderBy: [{ rol: 'asc' }, { nombreCompleto: 'asc' }],
      }),
    ]);
    return {
      catalogo: PERMISOS,
      roles: ROLES,
      porDefecto: PERMISOS_POR_ROL,
      fijosAdmin: FIJOS_ADMIN,
      // Con el ERP definiendo los permisos, `ajustes` es lo que rige y estas claves son de solo lectura.
      erp: { rige, claves: rige ? PERMISOS_DEL_ERP : [], donde: DONDE_EN_EL_ERP },
      ajustes,
      usuarios: usuarios.map((x) => ({
        ...x,
        efectivos: permisosEfectivos(x, ajustes),
      })),
    };
  }

  async guardar(u: UsuarioSesion, entrada: unknown) {
    // Mientras rige el ERP, de lo que manda la pantalla solo entra lo que el ERP no define;
    // lo demas queda como la app lo tenia guardado, para cuando el ERP devuelva el control.
    const nuevo = (await this.rigeElErp(u.empresaId))
      ? limpiar(guardarSinLasDelErp(limpiar(entrada), await this.propios(u.empresaId), GOBERNADAS))
      : limpiar(entrada);
    // El admin nunca se queda afuera: sus fijos no se pueden apagar.
    for (const c of FIJOS_ADMIN) {
      if (nuevo.roles.admin?.[c] === false) delete nuevo.roles.admin[c];
      for (const id of Object.keys(nuevo.usuarios)) {
        if (nuevo.usuarios[id]?.[c] === false) {
          const esAdmin = await this.prisma.client.usuario.findFirst({ where: { id: Number(id), empresaId: u.empresaId, rol: 'admin' }, select: { id: true } });
          if (esAdmin) delete nuevo.usuarios[id]![c];
        }
      }
    }
    // Excepciones solo para gente de esta empresa.
    const ids = Object.keys(nuevo.usuarios).map(Number).filter((n) => Number.isInteger(n));
    if (ids.length > 0) {
      const validos = new Set(
        (await this.prisma.client.usuario.findMany({ where: { id: { in: ids }, empresaId: u.empresaId }, select: { id: true } })).map((x) => x.id),
      );
      for (const id of Object.keys(nuevo.usuarios)) if (!validos.has(Number(id))) delete nuevo.usuarios[id];
    }
    // Sin mapas vacios: lo que quedo sin nada, se va.
    for (const rol of Object.keys(nuevo.roles) as Rol[]) if (Object.keys(nuevo.roles[rol] ?? {}).length === 0) delete nuevo.roles[rol];
    for (const id of Object.keys(nuevo.usuarios)) if (Object.keys(nuevo.usuarios[id] ?? {}).length === 0) delete nuevo.usuarios[id];
    const previo = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: CLAVE_AJUSTE } },
    });
    const valor = JSON.parse(JSON.stringify(nuevo));
    await this.prisma.client.ajuste.upsert({
      where: { empresaId_clave: { empresaId: u.empresaId, clave: CLAVE_AJUSTE } },
      create: { empresaId: u.empresaId, clave: CLAVE_AJUSTE, valor },
      update: { valor },
    });
    await this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion: 'permisos.configurar',
        entidad: 'ajuste',
        entidadId: CLAVE_AJUSTE,
        antes: previo?.valor ?? undefined,
        despues: valor,
      },
    });
    this.invalidar(u.empresaId);
    return nuevo;
  }
}

/** Solo roles y claves conocidos, solo booleanos; lo demas se descarta. */
function limpiar(x: unknown): AjustesPermisos {
  const salida: AjustesPermisos = { roles: {}, usuarios: {} };
  if (!x || typeof x !== 'object') return salida;
  const v = x as { roles?: unknown; usuarios?: unknown };
  const mapa = (m: unknown) => {
    const r: Partial<Record<string, boolean>> = {};
    if (m && typeof m === 'object') {
      for (const [k, val] of Object.entries(m as Record<string, unknown>)) {
        if (esPermisoClave(k) && typeof val === 'boolean') r[k] = val;
      }
    }
    return r as Partial<Record<(typeof CLAVES_PERMISO)[number], boolean>>;
  };
  if (v.roles && typeof v.roles === 'object') {
    for (const [rol, m] of Object.entries(v.roles as Record<string, unknown>)) {
      if ((ROLES as readonly string[]).includes(rol)) {
        const limpio = mapa(m);
        if (Object.keys(limpio).length) salida.roles[rol as Rol] = limpio;
      }
    }
  }
  if (v.usuarios && typeof v.usuarios === 'object') {
    for (const [id, m] of Object.entries(v.usuarios as Record<string, unknown>)) {
      if (!/^\d+$/.test(id)) throw new BadRequestException('Id de usuario invalido');
      const limpio = mapa(m);
      if (Object.keys(limpio).length) salida.usuarios[id] = limpio;
    }
  }
  return salida;
}
