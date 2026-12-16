import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { AVISO_AMIGO_INVISIBLE } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Quien regala y a quien: el id de alguien de la app (empleado) o el nombre de alguien que no
 * esta en la app (no recibe anuncio; RR.HH. se lo dice en persona).
 */
export interface ParejaInput {
  da: number | string;
  recibe: number | string;
}

/** Para comparar a la gente: un id o un nombre sin tildes ni mayusculas. */
function clave(x: number | string): string {
  return typeof x === 'number'
    ? `e${x}`
    : `n${x
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim()}`;
}

export interface AmigoInvisibleInput {
  titulo: string;
  mensaje: string;
  parejas: ParejaInput[];
}

/**
 * Lo que lee cada persona en su anuncio: a quien le regala, el mensaje de RR.HH. y que nadie mas
 * lo ve (la app del celular, hasta una version nueva, dice «Toda la empresa» debajo del autor).
 */
export function cuerpoAmigoInvisible(nombre: string, cargo: string | null, mensaje: string): string {
  // Algunos nombres del biométrico vienen como «Mauricio.Ramos».
  const limpio = nombre.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  const quien = cargo ? `${limpio} (${cargo})` : limpio;
  return [`Te tocó regalarle a ${quien}.`, mensaje.trim(), 'Solo tú ves este anuncio.'].filter(Boolean).join('\n\n');
}

/**
 * Amigo invisible (2026-12-16). RR.HH. ya sorteo las parejas: aca las carga y a cada persona
 * con cuenta le llega un anuncio fijado que solo ve ella, con el nombre de a quien le regala.
 * El aviso del celular no dice el nombre (se ve con el telefono bloqueado): el titulo (de fabrica
 * «Intercambio navideño») y AVISO_AMIGO_INVISIBLE. Las parejas las ven RR.HH. y el admin
 * (anuncios.amigo_invisible).
 * Al terminar, los anuncios se archivan y salen del muro.
 */
@Injectable()
export class AmigoInvisibleService {
  constructor(private readonly prisma: PrismaService) {}

  /** La gente activa de cada sucursal, para elegir quienes entran y armar las parejas. */
  async participantes(u: UsuarioSesion) {
    const [sucursales, gente] = await Promise.all([
      this.prisma.client.sucursal.findMany({ where: { empresaId: u.empresaId }, select: { id: true, nombre: true }, orderBy: { nombre: 'asc' } }),
      this.prisma.client.empleado.findMany({
        where: { empresaId: u.empresaId, activo: true, unidoAId: null },
        select: { id: true, nombre: true, sucursalId: true, ficha: { select: { cargo: true } }, usuario: { select: { activo: true } } },
        orderBy: { nombre: 'asc' },
      }),
    ]);
    const cuantos = new Map<number, number>();
    for (const e of gente) cuantos.set(e.sucursalId, (cuantos.get(e.sucursalId) ?? 0) + 1);
    return {
      sucursales: sucursales.filter((s) => cuantos.has(s.id)).map((s) => ({ ...s, personas: cuantos.get(s.id)! })),
      personas: gente.map((e) => ({
        id: e.id,
        nombre: e.nombre,
        sucursalId: e.sucursalId,
        cargo: e.ficha?.cargo?.trim() || null,
        conCuenta: !!e.usuario?.activo,
      })),
    };
  }

  /** Los ultimos, con sus parejas y si cada uno ya vio su anuncio. */
  async listar(u: UsuarioSesion) {
    const sorteos = await this.prisma.client.amigoInvisible.findMany({
      where: { empresaId: u.empresaId },
      include: { parejas: { orderBy: { id: 'asc' } } },
      orderBy: { id: 'desc' },
      take: 10,
    });
    const empleadoIds = [
      ...new Set(sorteos.flatMap((s) => s.parejas.flatMap((p) => [p.daEmpleadoId, p.recibeEmpleadoId])).filter((x): x is number => x !== null)),
    ];
    const anuncioIds = sorteos.flatMap((s) => s.parejas.map((p) => p.anuncioId)).filter((x): x is number => x !== null);
    const autorIds = sorteos.map((s) => s.creadoPorId).filter((x): x is number => x !== null);
    const [gente, anuncios, autores] = await Promise.all([
      this.prisma.client.empleado.findMany({
        where: { id: { in: empleadoIds } },
        select: { id: true, nombre: true, sucursal: { select: { nombre: true } }, ficha: { select: { cargo: true } } },
      }),
      this.prisma.client.anuncio.findMany({
        where: { id: { in: anuncioIds } },
        select: { id: true, paraUsuarioId: true, vistos: { select: { usuarioId: true } } },
      }),
      this.prisma.client.usuario.findMany({ where: { id: { in: autorIds } }, select: { id: true, nombreCompleto: true, email: true } }),
    ]);
    const persona = new Map(
      gente.map((e) => [e.id, { id: e.id as number | null, nombre: e.nombre, sucursal: e.sucursal.nombre, cargo: e.ficha?.cargo?.trim() || null, deFuera: false }]),
    );
    // Lo vio quien lo recibe (no cuenta si lo abrio otro).
    const vio = new Set(anuncios.filter((a) => a.vistos.some((v) => v.usuarioId === a.paraUsuarioId)).map((a) => a.id));
    const autor = new Map(autores.map((a) => [a.id, a.nombreCompleto || a.email]));
    const quien = (id: number | null, nombre: string | null) =>
      id !== null
        ? (persona.get(id) ?? { id, nombre: `#${id}`, sucursal: '', cargo: null, deFuera: false })
        : { id: null, nombre: nombre ?? '', sucursal: 'No está en la app', cargo: null, deFuera: true };
    return sorteos.map((s) => ({
      id: s.id,
      titulo: s.titulo,
      mensaje: s.mensaje,
      creado: s.creado,
      por: s.creadoPorId ? (autor.get(s.creadoPorId) ?? null) : null,
      terminado: s.terminado,
      parejas: s.parejas.map((p) => ({
        da: quien(p.daEmpleadoId, p.daNombre),
        recibe: quien(p.recibeEmpleadoId, p.recibeNombre),
        /** Sin anuncio: quien regala no tiene cuenta o no esta en la app, hay que decirselo en persona. */
        conAnuncio: p.anuncioId !== null,
        loVio: p.anuncioId !== null && vio.has(p.anuncioId),
      })),
    }));
  }

  async crear(u: UsuarioSesion, input: AmigoInvisibleInput) {
    const { parejas } = input;
    if (parejas.length < 2) throw new BadRequestException('Hacen falta al menos 2 parejas');
    const dan = new Set<string>();
    const reciben = new Set<string>();
    for (const p of parejas) {
      const [da, recibe] = [clave(p.da), clave(p.recibe)];
      if (da === recibe) throw new BadRequestException('Alguien quedó regalándose a sí mismo: revisa las parejas');
      if (dan.has(da)) throw new BadRequestException('Una persona aparece dos veces regalando: revisa las parejas');
      if (reciben.has(recibe)) throw new BadRequestException('Una persona recibe dos regalos: revisa las parejas');
      dan.add(da);
      reciben.add(recibe);
    }
    const ids = [...new Set(parejas.flatMap((p) => [p.da, p.recibe]).filter((x): x is number => typeof x === 'number'))];
    const danIds = parejas.map((p) => p.da).filter((x): x is number => typeof x === 'number');
    const gente = await this.prisma.client.empleado.findMany({
      where: { id: { in: ids }, empresaId: u.empresaId, activo: true, unidoAId: null },
      select: { id: true, nombre: true, ficha: { select: { cargo: true } }, usuario: { select: { id: true, activo: true } } },
    });
    if (gente.length !== ids.length) throw new BadRequestException('Alguien de la lista ya no está activo: vuelve a cargar la página');
    const de = new Map(gente.map((e) => [e.id, e]));

    // Nadie recibe dos anuncios a la vez: si ya regala en otro amigo invisible sin terminar, se avisa.
    const yaRegalan = await this.prisma.client.amigoInvisiblePareja.findMany({
      where: { daEmpleadoId: { in: danIds }, amigoInvisible: { empresaId: u.empresaId, terminado: null } },
      select: { daEmpleadoId: true },
    });
    if (yaRegalan.length > 0) {
      const nombres = yaRegalan.map((p) => (p.daEmpleadoId !== null ? (de.get(p.daEmpleadoId)?.nombre ?? `#${p.daEmpleadoId}`) : ''));
      throw new BadRequestException(`Ya están en otro amigo invisible sin terminar: ${nombres.join(', ')}`);
    }

    const titulo = input.titulo.trim();
    const quien = u.nombreCompleto || u.email;
    const creado = await this.prisma.client.$transaction(async (tx) => {
      const sorteo = await tx.amigoInvisible.create({
        data: { empresaId: u.empresaId, titulo, mensaje: input.mensaje.trim(), creadoPorId: u.id },
      });
      const avisos: Array<{ usuarioId: number; anuncioId: number }> = [];
      for (const p of parejas) {
        const da = typeof p.da === 'number' ? de.get(p.da)! : null;
        const recibe = typeof p.recibe === 'number' ? de.get(p.recibe)! : null;
        // Solo quien esta en la app y tiene cuenta recibe su anuncio.
        const usuarioId = da?.usuario?.activo ? da.usuario.id : null;
        let anuncioId: number | null = null;
        if (usuarioId !== null) {
          const anuncio = await tx.anuncio.create({
            data: {
              empresaId: u.empresaId,
              titulo,
              cuerpo: recibe
                ? cuerpoAmigoInvisible(recibe.nombre, recibe.ficha?.cargo?.trim() || null, input.mensaje)
                : cuerpoAmigoInvisible(String(p.recibe).trim(), null, input.mensaje),
              autorId: u.id,
              areaId: null,
              fijado: true,
              paraUsuarioId: usuarioId,
            },
            select: { id: true },
          });
          anuncioId = anuncio.id;
          avisos.push({ usuarioId, anuncioId });
        }
        await tx.amigoInvisiblePareja.create({
          data: {
            amigoInvisibleId: sorteo.id,
            daEmpleadoId: da?.id ?? null,
            daNombre: da ? null : String(p.da).trim(),
            recibeEmpleadoId: recibe?.id ?? null,
            recibeNombre: recibe ? null : String(p.recibe).trim(),
            anuncioId,
          },
        });
      }
      // Un aviso con su propio texto: dice donde mirar, nunca el nombre. Va como
      // aviso_general porque la app instalada ya lo muestra con titulo y texto.
      // No depende del interruptor «Anuncios nuevos»: le llega a todos.
      if (avisos.length > 0) {
        await tx.notificacionOutbox.createMany({
          data: avisos.map((a) => ({
            empresaId: u.empresaId,
            canal: 'inapp' as const,
            usuarioId: a.usuarioId,
            destinatario: String(a.usuarioId),
            plantilla: 'aviso_general',
            payload: { anuncioId: a.anuncioId, titulo, cuerpo: AVISO_AMIGO_INVISIBLE, de: quien },
            estado: 'enviado' as const,
            enviadoEn: new Date(),
          })),
        });
      }
      await tx.auditoria.create({
        data: {
          empresaId: u.empresaId,
          usuarioId: u.id,
          accion: 'amigo_invisible.crear',
          entidad: 'amigo_invisible',
          entidadId: String(sorteo.id),
          despues: { titulo, parejas: parejas.length, avisados: avisos.length },
        },
      });
      return sorteo;
    });
    return { id: creado.id };
  }

  /** Terminar: los anuncios se archivan y salen del muro de cada persona. */
  async terminar(u: UsuarioSesion, id: number) {
    const sorteo = await this.prisma.client.amigoInvisible.findFirst({
      where: { id, empresaId: u.empresaId },
      include: { parejas: { select: { anuncioId: true } } },
    });
    if (!sorteo) throw new NotFoundException('Amigo invisible no encontrado');
    if (sorteo.terminado) throw new BadRequestException('Ya está terminado');
    const anuncioIds = sorteo.parejas.map((p) => p.anuncioId).filter((x): x is number => x !== null);
    await this.prisma.client.$transaction([
      this.prisma.client.anuncio.updateMany({ where: { id: { in: anuncioIds } }, data: { archivado: true } }),
      this.prisma.client.amigoInvisible.update({ where: { id }, data: { terminado: new Date() } }),
      this.prisma.client.auditoria.create({
        data: { empresaId: u.empresaId, usuarioId: u.id, accion: 'amigo_invisible.terminar', entidad: 'amigo_invisible', entidadId: String(id) },
      }),
    ]);
    return { ok: true };
  }
}
