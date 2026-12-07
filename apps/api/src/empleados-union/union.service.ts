import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@asistencia/db';
import type { UsuarioSesion } from '@asistencia/shared';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient;

/** El vínculo con el ERP del registro unido, tal cual estaba, para devolvérselo al separar. */
type VinculoGuardado = Omit<Prisma.ErpVinculoUncheckedCreateInput, 'empleadoId'>;

/**
 * Lo que pasó del registro unido al que quedó (ADR-139). Con esto «Separar» devuelve cada
 * cosa a su lugar.
 */
interface Movidos {
  marcacion: number[];
  marcaMovil: number[];
  permiso: number[];
  horaExtra: number[];
  adelanto: number[];
  vacacionAjuste: number[];
  descuentoMes: number[];
  erpEnvio: number[];
  reglaTolerancia: number[];
  empleadoHorario: number[];
  requisitos: string[];
  ficha: boolean;
  foto: boolean;
  /** 'movido': el vínculo pasó al que quedó; un objeto: el vínculo que tenía y se quitó. */
  vinculo: 'movido' | VinculoGuardado | null;
  /** Tolerancias y horarios especiales que lo nombraban: si el que quedó ya estaba. */
  toleranciaDia: Array<{ id: number; yaEstaba: boolean }>;
  horarioEspecial: Array<{ id: number; yaEstaba: boolean }>;
  activoAntes: boolean;
  /** Lo de antes de la fecha de corte: no pasó al que queda; si se eligió, fue a otra persona. */
  corte?: { desde: string; antesA: number | null; marcacion: number[]; marcaMovil: number[]; permiso: number[]; horaExtra: number[] } | null;
}

/**
 * La fecha de corte (ADR-139): un ID del biométrico que se le dio a otra persona (Luis dejó el
 * ID 2 de Satélite y después se lo dieron a Emerson). Solo pasa lo de `desde` en adelante; lo de
 * antes va a `antesA` (la persona que tenía el ID) o se queda en el registro unido.
 */
export interface Corte {
  desde: string | null;
  antesA: number | null;
}
const SIN_CORTE: Corte = { desde: null, antesA: null };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const sinTildes = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Unir dos registros de la misma persona (ADR-139). Un traslado de sucursal deja dos registros:
 * el equipo nuevo no conoce a la persona y la app crea otro. RR.HH. elige cuál queda (el que tiene
 * la cuenta) y todo lo del otro pasa a ese: marcas del reloj y del celular, permisos, horas extra,
 * vacaciones, anticipos, descuentos y lo enviado al ERP. La ficha que vale es la del que queda; del
 * otro solo se toma lo que le falte. El otro queda como «otro ID del biométrico»: el receptor le
 * manda sus marcas nuevas al que quedó. Se puede deshacer con «Separar».
 */
@Injectable()
export class UnionService {
  constructor(private readonly prisma: PrismaService) {}

  /** Para la página de la persona: con quién está unida y con quién se podría unir. */
  async estado(u: UsuarioSesion, empleadoId: number) {
    const db = this.prisma.client;
    const e = await this.empleado(u, empleadoId);
    const [unidos, todos, uniones] = await Promise.all([
      db.empleado.findMany({
        where: { empresaId: u.empresaId, unidoAId: empleadoId },
        select: { id: true, nombre: true, pin: true, sucursal: { select: { nombre: true } } },
      }),
      db.empleado.findMany({
        where: { empresaId: u.empresaId, unidoAId: null, id: { not: empleadoId } },
        select: {
          id: true,
          nombre: true,
          pin: true,
          activo: true,
          sucursal: { select: { nombre: true } },
          usuario: { select: { email: true } },
          erpVinculo: { select: { erpEmpleado: true } },
          _count: { select: { marcaciones: true } },
        },
        orderBy: { nombre: 'asc' },
      }),
      db.unionEmpleado.findMany({
        where: { empresaId: u.empresaId, separado: null, OR: [{ principalId: empleadoId }, { unidoId: empleadoId }] },
        orderBy: { id: 'desc' },
      }),
    ]);
    const porNombre = await this.nombresDeUsuarios(u.empresaId, uniones.map((x) => x.porId));
    const miErp = (await db.erpVinculo.findUnique({ where: { empleadoId }, select: { erpEmpleado: true } }))?.erpEmpleado ?? null;
    const miNombre = sinTildes(e.nombre);
    const candidatos = todos
      .map((c) => ({
        id: c.id,
        nombre: c.nombre,
        pin: c.pin,
        sucursal: c.sucursal.nombre,
        activo: c.activo,
        cuenta: c.usuario?.email ?? null,
        erp: c.erpVinculo?.erpEmpleado ?? null,
        marcas: c._count.marcaciones,
        mismoNombre: sinTildes(c.nombre) === miNombre,
        mismoErp: !!miErp && c.erpVinculo?.erpEmpleado === miErp,
      }))
      .sort((a, b) => Number(b.mismoNombre || b.mismoErp) - Number(a.mismoNombre || a.mismoErp) || a.nombre.localeCompare(b.nombre, 'es'));
    const unidoA = e.unidoAId ? await db.empleado.findUnique({ where: { id: e.unidoAId }, select: { id: true, nombre: true } }) : null;
    const unionDe = (unidoId: number) => uniones.find((x) => x.unidoId === unidoId && x.principalId === empleadoId);
    return {
      unidoA,
      unidos: unidos.map((x) => {
        const un = unionDe(x.id);
        return {
          unionId: un?.id ?? null,
          id: x.id,
          nombre: x.nombre,
          pin: x.pin,
          sucursal: x.sucursal.nombre,
          cuando: un?.cuando ?? null,
          por: un?.porId ? (porNombre.get(un.porId) ?? null) : null,
        };
      }),
      candidatos: e.unidoAId ? [] : candidatos,
    };
  }

  /** Lo que pasaría al unir, sin tocar nada: cuánto pasa, los avisos y si hay algo que lo frena. */
  async previa(u: UsuarioSesion, principalId: number, unidoId: number, corte: Corte = SIN_CORTE) {
    const r = await this.revisar(u, principalId, unidoId, corte);
    const { principal, otro } = r;
    let freno = r.freno;
    const db = this.prisma.client;
    const f = filtros(corte.desde);
    const [reloj, celular, permisos, horas, adelantos, ajustes, descuentos] = await Promise.all([
      db.marcacion.count({ where: { empleadoId: unidoId, origen: 'biometrico', ...f.marcacion.desde } }),
      db.marcaMovil.count({ where: { empleadoId: unidoId, ...f.marcaMovil.desde } }),
      db.permiso.findMany({ where: { empleadoId: unidoId, ...f.permiso.desde }, select: { id: true, fechaDesde: true, fechaHasta: true, estado: true } }),
      db.horaExtra.findMany({ where: { empleadoId: unidoId, ...f.horaExtra.desde }, select: { fecha: true } }),
      db.adelanto.count({ where: { empleadoId: unidoId } }),
      db.vacacionAjuste.count({ where: { empleadoId: unidoId } }),
      db.descuentoMes.count({ where: { empleadoId: unidoId } }),
    ]);
    const manuales = await db.marcacion.count({ where: { empleadoId: unidoId, origen: { not: 'biometrico' }, ...f.marcacion.desde } });
    // Lo de antes del corte: cuánto es y a quién va.
    let antes: { a: string | null; marcas: number; otros: number } | null = null;
    if (corte.desde) {
      const [m, mm, pe, he] = await Promise.all([
        db.marcacion.count({ where: { empleadoId: unidoId, ...f.marcacion.antes } }),
        db.marcaMovil.count({ where: { empleadoId: unidoId, ...f.marcaMovil.antes } }),
        db.permiso.count({ where: { empleadoId: unidoId, ...f.permiso.antes } }),
        db.horaExtra.count({ where: { empleadoId: unidoId, ...f.horaExtra.antes } }),
      ]);
      const destino = corte.antesA ? await db.empleado.findFirst({ where: { id: corte.antesA, empresaId: u.empresaId }, select: { nombre: true, pin: true, unidoAId: true } }) : null;
      if (corte.antesA && (!destino || destino.unidoAId || corte.antesA === principalId || corte.antesA === unidoId)) freno ??= 'Lo de antes del corte tiene que ir a otra persona.';
      antes = { a: destino ? `${destino.nombre} (ID ${destino.pin})` : null, marcas: m, otros: mm + pe + he };
    }
    const pasan = [
      { que: 'Marcas del reloj', n: reloj },
      { que: 'Marcas a mano o del celular', n: manuales },
      { que: 'Marcas desde el celular (con foto)', n: celular },
      { que: 'Permisos y vacaciones', n: permisos.length },
      { que: 'Horas extra', n: horas.length },
      { que: 'Anticipos y préstamos', n: adelantos },
      { que: 'Ajustes de vacaciones', n: ajustes },
      { que: 'Descuentos del mes', n: descuentos },
    ].filter((x) => x.n > 0);

    const avisos: string[] = [];
    const [horasP, permisosP] = await Promise.all([
      db.horaExtra.findMany({ where: { empleadoId: principalId }, select: { fecha: true } }),
      db.permiso.findMany({
        where: { empleadoId: principalId, estado: { notIn: ['rechazado', 'cancelado'] } },
        select: { fechaDesde: true, fechaHasta: true },
      }),
    ]);
    const diasHoras = new Set(horasP.map((h) => iso(h.fecha)));
    const repetidas = [...new Set(horas.map((h) => iso(h.fecha)).filter((f) => diasHoras.has(f)))];
    if (repetidas.length) avisos.push(`Los dos tienen horas extra el ${repetidas.join(', ')}: revísalas después de unir.`);
    const choca = permisos.filter(
      (p) => !['rechazado', 'cancelado'].includes(p.estado) && permisosP.some((q) => p.fechaDesde <= q.fechaHasta && q.fechaDesde <= p.fechaHasta),
    );
    if (choca.length) avisos.push(`${choca.length === 1 ? 'Un permiso cae' : `${choca.length} permisos caen`} en días que el que queda ya tiene con permiso: revísalos después de unir.`);
    const [fichaP, fotoP] = await Promise.all([
      db.empleadoFicha.findUnique({ where: { empleadoId: principalId }, select: { empleadoId: true } }),
      db.empleadoFoto.findUnique({ where: { empleadoId: principalId }, select: { empleadoId: true } }),
    ]);
    const [fichaO, fotoO] = await Promise.all([
      db.empleadoFicha.findUnique({ where: { empleadoId: unidoId }, select: { empleadoId: true } }),
      db.empleadoFoto.findUnique({ where: { empleadoId: unidoId }, select: { empleadoId: true } }),
    ]);
    if (!fichaP && fichaO) avisos.push('El que queda no tiene ficha: se usa la del otro.');
    if (!fotoP && fotoO) avisos.push('El que queda no tiene foto: se usa la del otro.');
    return { principal, otro, pasan, antes, sugerencia: await this.sugerirCorte(unidoId), avisos, freno };
  }

  /**
   * Si el ID del registro unido pasó de una persona a otra, sus marcas tienen un hueco largo: nadie
   * marcó con ese ID por semanas. Se sugiere cortar en la primera marca después del hueco.
   */
  private async sugerirCorte(unidoId: number): Promise<{ desde: string; texto: string } | null> {
    const dias = await this.prisma.client.$queryRaw<Array<{ dia: Date }>>(Prisma.sql`
      SELECT DISTINCT punch_local::date AS dia FROM marcacion WHERE empleado_id = ${unidoId} AND origen = 'biometrico' ORDER BY 1`);
    let mejor: { desde: Date; hasta: Date; dias: number } | null = null;
    for (let i = 1; i < dias.length; i++) {
      const gap = (dias[i]!.dia.getTime() - dias[i - 1]!.dia.getTime()) / 86_400_000;
      if (gap >= 30 && (!mejor || gap > mejor.dias)) mejor = { desde: dias[i]!.dia, hasta: dias[i - 1]!.dia, dias: gap };
    }
    if (!mejor) return null;
    const corto = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    return {
      desde: iso(mejor.desde),
      texto: `Nadie marcó con este ID del ${corto(mejor.hasta)} al ${corto(mejor.desde)} (${Math.round(mejor.dias)} días). Si el ID se le dio a otra persona, lo de antes no es de esta.`,
    };
  }

  async unir(u: UsuarioSesion, principalId: number, unidoId: number, corte: Corte = SIN_CORTE) {
    const { freno, principal, otro } = await this.revisar(u, principalId, unidoId, corte);
    if (freno) throw new BadRequestException(freno);
    if (corte.antesA) {
      const d = await this.prisma.client.empleado.findFirst({ where: { id: corte.antesA, empresaId: u.empresaId }, select: { unidoAId: true } });
      if (!d || d.unidoAId || corte.antesA === principalId || corte.antesA === unidoId) throw new BadRequestException('Lo de antes del corte tiene que ir a otra persona.');
    }
    const union = await this.prisma.client.$transaction(
      async (tx) => {
        const movidos = await this.mover(tx, u.empresaId, unidoId, principalId, corte);
        await tx.empleado.update({ where: { id: unidoId }, data: { unidoAId: principalId, activo: false } });
        return tx.unionEmpleado.create({
          data: { empresaId: u.empresaId, principalId, unidoId, porId: u.id, movidos: movidos as unknown as Prisma.InputJsonValue },
        });
      },
      { timeout: 60_000 },
    );
    await this.auditar(u, 'empleado.unir', principalId, null, { unionId: union.id, queda: principal, unido: otro, corte });
    return { unionId: union.id, principalId };
  }

  /** Deshace una unión: cada cosa vuelve al registro de donde vino, también las marcas que su ID mandó después. */
  async separar(u: UsuarioSesion, unionId: number) {
    const db = this.prisma.client;
    const un = await db.unionEmpleado.findFirst({ where: { id: unionId, empresaId: u.empresaId } });
    if (!un) throw new NotFoundException('Esa unión no existe');
    if (un.separado) throw new BadRequestException('Ya se separaron');
    const otro = await db.empleado.findUnique({ where: { id: un.unidoId }, select: { id: true, pin: true, sucursalId: true, unidoAId: true } });
    if (!otro || otro.unidoAId !== un.principalId) throw new BadRequestException('Ese registro ya no está unido');
    const m = un.movidos as unknown as Movidos;
    await db.$transaction(
      async (tx) => {
        const de = { empleadoId: un.principalId };
        const a = { empleadoId: un.unidoId };
        // Las marcas del reloj que su ID mandó después de unir también vuelven.
        const despues = await tx.marcacion.findMany({
          where: { empleadoId: un.principalId, origen: 'biometrico', pinRaw: otro.pin, dispositivo: { sucursalId: otro.sucursalId } },
          select: { id: true },
        });
        const marcas = [...new Set([...m.marcacion, ...despues.map((x) => x.id)])];
        await tx.marcacion.updateMany({ where: { id: { in: marcas }, ...de }, data: a });
        await tx.erpMarca.updateMany({ where: { marcacionId: { in: marcas }, ...de }, data: a });
        await tx.marcaMovil.updateMany({ where: { id: { in: m.marcaMovil }, ...de }, data: a });
        await tx.permiso.updateMany({ where: { id: { in: m.permiso }, ...de }, data: a });
        await tx.erpPermiso.updateMany({ where: { permisoId: { in: m.permiso }, ...de }, data: a });
        await tx.horaExtra.updateMany({ where: { id: { in: m.horaExtra }, ...de }, data: a });
        await tx.adelanto.updateMany({ where: { id: { in: m.adelanto }, ...de }, data: a });
        await tx.vacacionAjuste.updateMany({ where: { id: { in: m.vacacionAjuste }, ...de }, data: a });
        await tx.erpEnvio.updateMany({ where: { id: { in: m.erpEnvio }, ...de }, data: a });
        await tx.reglaTolerancia.updateMany({ where: { id: { in: m.reglaTolerancia }, ...de }, data: a });
        await tx.empleadoHorario.updateMany({ where: { id: { in: m.empleadoHorario }, ...de }, data: a });
        for (const d of await tx.descuentoMes.findMany({ where: { id: { in: m.descuentoMes }, ...de }, select: { id: true, clave: true } })) {
          await tx.descuentoMes.update({ where: { id: d.id }, data: { ...a, clave: claveDe(d.clave, un.unidoId) } });
        }
        for (const r of m.requisitos) {
          await tx.empleadoRequisito.updateMany({ where: { ...de, requisito: r as never }, data: a });
        }
        if (m.ficha && !(await tx.empleadoFicha.findUnique({ where: a }))) await tx.empleadoFicha.updateMany({ where: de, data: a });
        if (m.foto && !(await tx.empleadoFoto.findUnique({ where: a }))) await tx.empleadoFoto.updateMany({ where: de, data: a });
        if (m.vinculo === 'movido') {
          if (!(await tx.erpVinculo.findUnique({ where: a }))) await tx.erpVinculo.updateMany({ where: de, data: a });
        } else if (m.vinculo) {
          await tx.erpVinculo.upsert({
            where: a,
            create: { ...m.vinculo, ...a },
            update: {},
          });
        }
        // Lo de antes del corte que fue a otra persona vuelve al registro unido.
        if (m.corte?.antesA) {
          const de2 = { empleadoId: m.corte.antesA };
          await tx.marcacion.updateMany({ where: { id: { in: m.corte.marcacion }, ...de2 }, data: a });
          await tx.erpMarca.updateMany({ where: { marcacionId: { in: m.corte.marcacion }, ...de2 }, data: a });
          await tx.marcaMovil.updateMany({ where: { id: { in: m.corte.marcaMovil }, ...de2 }, data: a });
          await tx.permiso.updateMany({ where: { id: { in: m.corte.permiso }, ...de2 }, data: a });
          await tx.erpPermiso.updateMany({ where: { permisoId: { in: m.corte.permiso }, ...de2 }, data: a });
          await tx.horaExtra.updateMany({ where: { id: { in: m.corte.horaExtra }, ...de2 }, data: a });
        }
        await this.listas(tx, 'toleranciaDia', m.toleranciaDia, un.principalId, un.unidoId);
        await this.listas(tx, 'horarioEspecial', m.horarioEspecial, un.principalId, un.unidoId);
        await tx.empleado.update({ where: { id: un.unidoId }, data: { unidoAId: null, activo: m.activoAntes } });
        await tx.unionEmpleado.update({ where: { id: un.id }, data: { separado: new Date(), separadoPorId: u.id } });
      },
      { timeout: 60_000 },
    );
    await this.auditar(u, 'empleado.separar', un.principalId, { unionId: un.id, unidoId: un.unidoId }, null);
    return { ok: true, unidoId: un.unidoId };
  }

  // ---------- por dentro ----------

  private async empleado(u: UsuarioSesion, id: number) {
    const e = await this.prisma.client.empleado.findFirst({ where: { id, empresaId: u.empresaId }, select: { id: true, nombre: true, unidoAId: true } });
    if (!e) throw new NotFoundException('Persona no encontrada');
    return e;
  }

  /** Los dos registros con lo que se muestra en la ventana, y la razón si no se pueden unir. */
  private async revisar(u: UsuarioSesion, principalId: number, unidoId: number, corte: Corte = SIN_CORTE) {
    if (principalId === unidoId) throw new BadRequestException('Elige otro registro');
    if (corte.antesA && !corte.desde) throw new BadRequestException('Falta la fecha de corte');
    const db = this.prisma.client;
    const leer = (id: number) =>
      db.empleado.findFirst({
        where: { id, empresaId: u.empresaId },
        select: {
          id: true,
          nombre: true,
          pin: true,
          activo: true,
          unidoAId: true,
          sucursal: { select: { nombre: true } },
          usuario: { select: { email: true } },
          erpVinculo: { select: { erpEmpleado: true, erpNombre: true } },
          _count: { select: { marcaciones: true, unidos: true } },
        },
      });
    const [p, o] = await Promise.all([leer(principalId), leer(unidoId)]);
    if (!p || !o) throw new NotFoundException('Persona no encontrada');
    const resumen = (e: NonNullable<typeof p>) => ({
      id: e.id,
      nombre: e.nombre,
      pin: e.pin,
      sucursal: e.sucursal.nombre,
      activo: e.activo,
      cuenta: e.usuario?.email ?? null,
      erp: e.erpVinculo ? (e.erpVinculo.erpEmpleado ?? 'No va al ERP') : null,
      marcas: e._count.marcaciones,
    });
    let freno: string | null = null;
    if (p.unidoAId) freno = `${p.nombre} (ID ${p.pin}) ya está unido a otro registro.`;
    else if (o.unidoAId) freno = `${o.nombre} (ID ${o.pin}) ya está unido a otro registro.`;
    else if (o._count.unidos) freno = `${o.nombre} (ID ${o.pin}) tiene otros registros unidos: únelos al que queda, o sepáralos primero.`;
    else if (o.usuario && p.usuario) freno = `Los dos tienen cuenta (${p.usuario.email} y ${o.usuario.email}): primero desactiva la que no se usa.`;
    else if (o.usuario) freno = `La cuenta ${o.usuario.email} está en el otro registro: deja como principal el que tiene la cuenta.`;
    else if (p.erpVinculo?.erpEmpleado && o.erpVinculo?.erpEmpleado && p.erpVinculo.erpEmpleado !== o.erpVinculo.erpEmpleado)
      freno = `Están vinculados a personas distintas del ERP (${p.erpVinculo.erpEmpleado} y ${o.erpVinculo.erpEmpleado}): primero corrige el vínculo.`;
    else if (p.erpVinculo && !p.erpVinculo.erpEmpleado && o.erpVinculo?.erpEmpleado)
      freno = `El que queda está como «No va al ERP» y el otro va como ${o.erpVinculo.erpEmpleado}: primero vincula el que queda.`;
    return { principal: resumen(p), otro: resumen(o), freno };
  }

  private async mover(tx: Tx, empresaId: number, de: number, a: number, corte: Corte): Promise<Movidos> {
    const ids = async (lista: Promise<Array<{ id: number }>>) => (await lista).map((x) => x.id);
    const w = { empleadoId: de };
    const d = { empleadoId: a };
    // Primero lo de antes del corte: va a quien tenía el ID, o se queda en el registro unido.
    const f = filtros(corte.desde);
    let antes: NonNullable<Movidos['corte']> | null = null;
    if (corte.desde) {
      antes = {
        desde: corte.desde,
        antesA: corte.antesA,
        marcacion: await ids(tx.marcacion.findMany({ where: { ...w, ...f.marcacion.antes }, select: { id: true } })),
        marcaMovil: await ids(tx.marcaMovil.findMany({ where: { ...w, ...f.marcaMovil.antes }, select: { id: true } })),
        permiso: await ids(tx.permiso.findMany({ where: { ...w, ...f.permiso.antes }, select: { id: true } })),
        horaExtra: await ids(tx.horaExtra.findMany({ where: { ...w, ...f.horaExtra.antes }, select: { id: true } })),
      };
      if (corte.antesA) {
        const b = { empleadoId: corte.antesA };
        await tx.marcacion.updateMany({ where: { id: { in: antes.marcacion } }, data: b });
        await tx.erpMarca.updateMany({ where: { marcacionId: { in: antes.marcacion } }, data: b });
        await tx.marcaMovil.updateMany({ where: { id: { in: antes.marcaMovil } }, data: b });
        await tx.permiso.updateMany({ where: { id: { in: antes.permiso } }, data: b });
        await tx.erpPermiso.updateMany({ where: { permisoId: { in: antes.permiso } }, data: b });
        await tx.horaExtra.updateMany({ where: { id: { in: antes.horaExtra } }, data: b });
        await tx.jornadaCalculada.deleteMany({ where: b });
      }
    }
    const fuera = (lista: number[] | undefined) => (lista?.length ? { id: { notIn: lista } } : {});
    const m: Movidos = {
      marcacion: await ids(tx.marcacion.findMany({ where: { ...w, ...fuera(antes?.marcacion) }, select: { id: true } })),
      marcaMovil: await ids(tx.marcaMovil.findMany({ where: { ...w, ...fuera(antes?.marcaMovil) }, select: { id: true } })),
      permiso: await ids(tx.permiso.findMany({ where: { ...w, ...fuera(antes?.permiso) }, select: { id: true } })),
      horaExtra: await ids(tx.horaExtra.findMany({ where: { ...w, ...fuera(antes?.horaExtra) }, select: { id: true } })),
      adelanto: await ids(tx.adelanto.findMany({ where: w, select: { id: true } })),
      vacacionAjuste: await ids(tx.vacacionAjuste.findMany({ where: w, select: { id: true } })),
      descuentoMes: [],
      erpEnvio: await ids(tx.erpEnvio.findMany({ where: w, select: { id: true } })),
      reglaTolerancia: [],
      empleadoHorario: [],
      requisitos: [],
      ficha: false,
      foto: false,
      vinculo: null,
      toleranciaDia: [],
      horarioEspecial: [],
      activoAntes: (await tx.empleado.findUniqueOrThrow({ where: { id: de }, select: { activo: true } })).activo,
      corte: antes,
    };
    await tx.marcacion.updateMany({ where: { id: { in: m.marcacion } }, data: d });
    await tx.erpMarca.updateMany({ where: { marcacionId: { in: m.marcacion } }, data: d });
    await tx.marcaMovil.updateMany({ where: { id: { in: m.marcaMovil } }, data: d });
    await tx.permiso.updateMany({ where: { id: { in: m.permiso } }, data: d });
    await tx.erpPermiso.updateMany({ where: { permisoId: { in: m.permiso } }, data: d });
    await tx.horaExtra.updateMany({ where: { id: { in: m.horaExtra } }, data: d });
    await tx.adelanto.updateMany({ where: w, data: d });
    await tx.vacacionAjuste.updateMany({ where: w, data: d });
    await tx.erpEnvio.updateMany({ where: w, data: d });
    // Lo calculado del día se vuelve a calcular.
    await tx.jornadaCalculada.deleteMany({ where: { empleadoId: { in: [de, a] } } });

    // Los descuentos guardan la persona en su clave: pasan los que no chocan.
    for (const x of await tx.descuentoMes.findMany({ where: w, select: { id: true, clave: true } })) {
      const clave = claveDe(x.clave, a);
      if (await tx.descuentoMes.findFirst({ where: { empresaId, clave }, select: { id: true } })) continue;
      await tx.descuentoMes.update({ where: { id: x.id }, data: { ...d, clave } });
      m.descuentoMes.push(x.id);
    }
    // Lo que es uno por persona: vale el del que queda; del otro, solo lo que le falte.
    if (!(await tx.reglaTolerancia.count({ where: d }))) {
      m.reglaTolerancia = await ids(tx.reglaTolerancia.findMany({ where: w, select: { id: true } }));
      await tx.reglaTolerancia.updateMany({ where: w, data: d });
    }
    if (!(await tx.empleadoHorario.count({ where: d }))) {
      m.empleadoHorario = await ids(tx.empleadoHorario.findMany({ where: w, select: { id: true } }));
      await tx.empleadoHorario.updateMany({ where: w, data: d });
    }
    const tiene = new Set((await tx.empleadoRequisito.findMany({ where: d, select: { requisito: true } })).map((r) => r.requisito));
    for (const r of await tx.empleadoRequisito.findMany({ where: w, select: { requisito: true } })) {
      if (tiene.has(r.requisito)) continue;
      await tx.empleadoRequisito.updateMany({ where: { ...w, requisito: r.requisito }, data: d });
      m.requisitos.push(r.requisito);
    }
    if (!(await tx.empleadoFicha.findUnique({ where: d })) && (await tx.empleadoFicha.findUnique({ where: w }))) {
      await tx.empleadoFicha.updateMany({ where: w, data: d });
      m.ficha = true;
    }
    if (!(await tx.empleadoFoto.findUnique({ where: d })) && (await tx.empleadoFoto.findUnique({ where: w }))) {
      await tx.empleadoFoto.updateMany({ where: w, data: d });
      m.foto = true;
    }
    const vo = await tx.erpVinculo.findUnique({ where: w });
    if (vo) {
      if (!(await tx.erpVinculo.findUnique({ where: d }))) {
        await tx.erpVinculo.updateMany({ where: w, data: d });
        m.vinculo = 'movido';
      } else {
        // Los dos con la misma persona del ERP: el del otro se quita, para que el ERP vea una sola ficha.
        const guardado = JSON.parse(JSON.stringify(vo)) as VinculoGuardado & { empleadoId?: number };
        delete guardado.empleadoId;
        m.vinculo = guardado;
        await tx.erpVinculo.delete({ where: w });
      }
    }
    for (const t of await tx.toleranciaDia.findMany({ where: { empresaId, empleadoIds: { has: de } }, select: { id: true, empleadoIds: true } })) {
      const yaEstaba = t.empleadoIds.includes(a);
      await tx.toleranciaDia.update({ where: { id: t.id }, data: { empleadoIds: [...new Set(t.empleadoIds.map((x) => (x === de ? a : x)))] } });
      m.toleranciaDia.push({ id: t.id, yaEstaba });
    }
    for (const h of await tx.horarioEspecial.findMany({ where: { empresaId, empleadoIds: { has: de } }, select: { id: true, empleadoIds: true } })) {
      const yaEstaba = h.empleadoIds.includes(a);
      await tx.horarioEspecial.update({ where: { id: h.id }, data: { empleadoIds: [...new Set(h.empleadoIds.map((x) => (x === de ? a : x)))] } });
      m.horarioEspecial.push({ id: h.id, yaEstaba });
    }
    return m;
  }

  /** Al separar, la tolerancia o el horario especial vuelve a nombrar al registro unido. */
  private async listas(tx: Tx, tabla: 'toleranciaDia' | 'horarioEspecial', filas: Movidos['toleranciaDia'], principal: number, unido: number) {
    for (const f of filas) {
      const fila =
        tabla === 'toleranciaDia'
          ? await tx.toleranciaDia.findUnique({ where: { id: f.id }, select: { empleadoIds: true } })
          : await tx.horarioEspecial.findUnique({ where: { id: f.id }, select: { empleadoIds: true } });
      if (!fila) continue;
      const lista = [...new Set([...fila.empleadoIds.filter((x) => f.yaEstaba || x !== principal), unido])];
      if (tabla === 'toleranciaDia') await tx.toleranciaDia.update({ where: { id: f.id }, data: { empleadoIds: lista } });
      else await tx.horarioEspecial.update({ where: { id: f.id }, data: { empleadoIds: lista } });
    }
  }

  private async nombresDeUsuarios(empresaId: number, ids: Array<number | null>) {
    const lista = [...new Set(ids.filter((x): x is number => x !== null))];
    if (!lista.length) return new Map<number, string>();
    const us = await this.prisma.client.usuario.findMany({
      where: { empresaId, id: { in: lista } },
      select: { id: true, email: true, nombreCompleto: true, empleado: { select: { nombre: true } } },
    });
    return new Map(us.map((x) => [x.id, x.empleado?.nombre ?? x.nombreCompleto?.trim() ?? x.email]));
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, antes: unknown, despues: unknown) {
    const json = (v: unknown) => (v === null ? Prisma.JsonNull : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));
    return this.prisma.client.auditoria.create({
      data: { empresaId: u.empresaId, usuarioId: u.id, accion, entidad: 'empleado', entidadId: String(id), antes: json(antes), despues: json(despues) },
    });
  }
}

/**
 * Los filtros de antes y desde la fecha de corte. `punch_local` es la hora de pared guardada como
 * UTC; la marca del celular guarda el instante real (La Paz es UTC−4).
 */
function filtros(desde: string | null) {
  if (!desde) {
    const nada = { desde: {}, antes: { id: -1 } };
    return { marcacion: nada, marcaMovil: nada, permiso: nada, horaExtra: nada };
  }
  const dia = new Date(`${desde}T00:00:00Z`);
  const instante = new Date(`${desde}T04:00:00Z`);
  return {
    marcacion: { desde: { punchLocal: { gte: dia } }, antes: { punchLocal: { lt: dia } } },
    marcaMovil: { desde: { hora: { gte: instante } }, antes: { hora: { lt: instante } } },
    permiso: { desde: { fechaDesde: { gte: dia } }, antes: { fechaDesde: { lt: dia } } },
    horaExtra: { desde: { fecha: { gte: dia } }, antes: { fecha: { lt: dia } } },
  };
}

/** La clave de un descuento empieza con la persona («empleadoId:mes:concepto:…»). */
function claveDe(clave: string, empleadoId: number): string {
  const i = clave.indexOf(':');
  return i < 0 ? clave : `${empleadoId}${clave.slice(i)}`;
}
