import { BadRequestException, Injectable } from '@nestjs/common';
import {
  CLAVES_PERMISO,
  FIJOS_ADMIN,
  PERMISOS,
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

const CLAVE_AJUSTE = 'permisos';
const CACHE_MS = 10_000;

/**
 * Permisos por rol y por usuario (ADR-029). Los ajustes viven en el ajuste
 * 'permisos' de la empresa y se leen en cada request (con cache corta), asi
 * un cambio del admin aplica al instante sin cerrar sesion.
 */
@Injectable()
export class PermisosAccesoService {
  private readonly cache = new Map<number, { valor: AjustesPermisos; hasta: number }>();

  constructor(private readonly prisma: PrismaService) {}

  async ajustes(empresaId: number): Promise<AjustesPermisos> {
    const hit = this.cache.get(empresaId);
    if (hit && hit.hasta > Date.now()) return hit.valor;
    const fila = await this.prisma.client.ajuste.findUnique({
      where: { empresaId_clave: { empresaId, clave: CLAVE_AJUSTE } },
    });
    const valor = limpiar(fila?.valor);
    this.cache.set(empresaId, { valor, hasta: Date.now() + CACHE_MS });
    return valor;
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
    this.invalidar(usuario.empresaId);
    const nuevo: AjustesPermisos = JSON.parse(JSON.stringify(await this.ajustes(usuario.empresaId)));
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
    const [ajustes, usuarios] = await Promise.all([
      this.ajustes(empresaId),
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
      ajustes,
      usuarios: usuarios.map((x) => ({
        ...x,
        efectivos: permisosEfectivos(x, ajustes),
      })),
    };
  }

  async guardar(u: UsuarioSesion, entrada: unknown) {
    const nuevo = limpiar(entrada);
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
