import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy } from '@nestjs/common';
import {
  ALCANCES_LLAVE,
  LimiteDePedidos,
  esAlcanceLlave,
  leerCabeceraLlave,
  llaveSinEfecto,
  type AlcanceLlave,
} from '@asistencia/domain';
import type { UsuarioSesion } from '@asistencia/shared';
import type { LlaveIntegracion } from '@asistencia/db';
import { PrismaService } from '../prisma/prisma.service';

/** La llave con la que llego un pedido: lo que el guard deja en el request. */
export interface LlaveDelPedido {
  id: number;
  empresaId: number;
  nombre: string;
  clave: string;
  alcances: AlcanceLlave[];
}

/**
 * Pedidos por minuto de una llave. Una sola accion del ERP hace hasta unos 45
 * (Control diario con las bajas) y dos personas pueden coincidir.
 */
const PEDIDOS_POR_MINUTO = 300;
/** El ultimo uso se guarda como mucho una vez por minuto: no hay una escritura por cada lectura. */
const ANOTAR_USO_CADA_MS = 60_000;

function sha256(texto: string): string {
  return createHash('sha256').update(texto).digest('hex');
}

function iguales(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Llaves para que otro sistema (el ERP) lea la app (ADR-118).
 *
 * El secreto tiene 256 bits al azar: no se adivina, asi que no hay bloqueo por
 * intentos fallidos (bloquear por clave dejaria que cualquiera que la conozca
 * corte la integracion, y detras del proxy todas las IP son la misma). Cada
 * fallo queda en el log, sin el secreto.
 */
@Injectable()
export class LlavesService implements OnModuleDestroy {
  private readonly log = new Logger(LlavesService.name);
  private readonly limite = new LimiteDePedidos(PEDIDOS_POR_MINUTO, 60_000);
  /** Usos todavia sin guardar, por llave: cuantos, desde cuando, la hora del ultimo y el reloj que los guarda. */
  private readonly usos = new Map<number, { n: number; desde: number; ultimo: number; reloj: NodeJS.Timeout | null }>();

  constructor(private readonly prisma: PrismaService) {}

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.usos.keys()].map((id) => this.guardarUsos(id)));
  }

  /**
   * La llave de la cabecera `Authorization`, si vale: existe, el secreto es el
   * suyo, no esta revocada ni vencida. Si no, null: quien llama responde 401
   * sin decir cual de las cosas fallo.
   */
  async verificar(cabecera: unknown): Promise<LlaveDelPedido | null> {
    const leida = leerCabeceraLlave(cabecera);
    if (!leida) return null;
    const llave = await this.prisma.client.llaveIntegracion.findUnique({ where: { clave: leida.clave } });
    // Se compara siempre, exista o no la llave: la respuesta tarda lo mismo.
    const ok = iguales(llave?.secretoHash ?? sha256(''), sha256(leida.secreto));
    if (!llave || !ok) {
      this.log.warn(`Llave de integracion rechazada: ${llave ? 'secreto incorrecto' : 'no existe'} (${leida.clave})`);
      return null;
    }
    const motivo = llaveSinEfecto(llave, new Date());
    if (motivo) {
      this.log.warn(`Llave de integracion ${motivo} (${llave.clave})`);
      return null;
    }
    return {
      id: llave.id,
      empresaId: llave.empresaId,
      nombre: llave.nombre,
      clave: llave.clave,
      alcances: llave.alcances.filter(esAlcanceLlave),
    };
  }

  /** Cuenta el pedido. Devuelve 0 si entra, o los segundos que faltan para volver a pedir. */
  contar(llaveId: number): number {
    const ahora = Date.now();
    if (!this.limite.pasar(String(llaveId), ahora)) return Math.max(1, this.limite.segundosParaVolver(String(llaveId), ahora));
    // El primer uso se guarda ya: asi la pantalla muestra enseguida que la llave funciona.
    const u = this.usos.get(llaveId) ?? { n: 0, desde: ahora - ANOTAR_USO_CADA_MS, ultimo: ahora, reloj: null };
    this.usos.set(llaveId, u);
    u.n += 1;
    u.ultimo = ahora;
    const falta = ANOTAR_USO_CADA_MS - (ahora - u.desde);
    if (falta <= 0) void this.guardarUsos(llaveId);
    else if (!u.reloj) {
      // Los demas se juntan y se guardan al cumplirse el minuto, aunque la llave no vuelva a usarse.
      u.reloj = setTimeout(() => void this.guardarUsos(llaveId), falta);
      u.reloj.unref();
    }
    return 0;
  }

  private async guardarUsos(llaveId: number): Promise<void> {
    const u = this.usos.get(llaveId);
    if (!u) return;
    if (u.reloj) clearTimeout(u.reloj);
    u.reloj = null;
    if (u.n === 0) return;
    const n = u.n;
    u.n = 0;
    u.desde = Date.now();
    await this.prisma.client.llaveIntegracion
      .update({ where: { id: llaveId }, data: { ultimoUso: new Date(u.ultimo), usos: { increment: n } } })
      .catch((e: unknown) => this.log.warn(`No se pudo anotar el uso de la llave ${llaveId}: ${String(e)}`));
  }

  // ---------- Lo que hace el admin en Configuracion → Integraciones ----------

  async listar(empresaId: number) {
    const filas = await this.prisma.client.llaveIntegracion.findMany({
      where: { empresaId },
      include: { creadaPor: { select: { nombreCompleto: true, email: true } } },
      orderBy: { id: 'desc' },
    });
    const ahora = new Date();
    return {
      alcances: ALCANCES_LLAVE,
      pedidosPorMinuto: PEDIDOS_POR_MINUTO,
      llaves: filas.map((l) => ({
        ...this.vista(l, ahora),
        creadaPor: l.creadaPor ? l.creadaPor.nombreCompleto || l.creadaPor.email : null,
      })),
    };
  }

  /** Crea la llave y devuelve el secreto. Es la unica vez que se ve: en la base queda su sha256. */
  async crear(u: UsuarioSesion, input: { nombre: string; alcances: string[]; dias?: number | null }) {
    const alcances = this.alcancesValidos(input.alcances);
    const clave = `asis_${randomBytes(12).toString('hex')}`;
    const secreto = randomBytes(32).toString('base64url');
    const llave = await this.prisma.client.llaveIntegracion.create({
      data: {
        empresaId: u.empresaId,
        nombre: input.nombre,
        clave,
        secretoHash: sha256(secreto),
        alcances,
        creadaPorId: u.id,
        expira: input.dias ? new Date(Date.now() + input.dias * 86_400_000) : null,
      },
    });
    await this.auditar(u, 'integracion.llave_crear', llave.id, null, { nombre: llave.nombre, clave, alcances, expira: llave.expira });
    return { llave: this.vista(llave, new Date()), secreto };
  }

  async cambiarAlcances(u: UsuarioSesion, id: number, alcancesPedidos: string[]) {
    const alcances = this.alcancesValidos(alcancesPedidos);
    const antes = await this.deLaEmpresa(u.empresaId, id);
    if (antes.revocada) throw new BadRequestException('La llave está revocada');
    const llave = await this.prisma.client.llaveIntegracion.update({ where: { id }, data: { alcances } });
    await this.auditar(u, 'integracion.llave_alcances', id, { alcances: antes.alcances }, { alcances });
    return this.vista(llave, new Date());
  }

  /** Deja de valer en el acto y no se puede volver a prender: se crea otra. */
  async revocar(u: UsuarioSesion, id: number) {
    const antes = await this.deLaEmpresa(u.empresaId, id);
    if (antes.revocada) return this.vista(antes, new Date());
    const llave = await this.prisma.client.llaveIntegracion.update({ where: { id }, data: { revocada: new Date() } });
    await this.auditar(u, 'integracion.llave_revocar', id, { nombre: antes.nombre, clave: antes.clave }, { revocada: llave.revocada });
    return this.vista(llave, new Date());
  }

  private alcancesValidos(pedidos: string[]): AlcanceLlave[] {
    const alcances = [...new Set(pedidos)];
    const malos = alcances.filter((a) => !esAlcanceLlave(a));
    if (malos.length) throw new BadRequestException(`Alcance desconocido: ${malos.join(', ')}`);
    if (!alcances.length) throw new BadRequestException('Elige al menos una cosa que la llave pueda leer');
    return alcances as AlcanceLlave[];
  }

  private async deLaEmpresa(empresaId: number, id: number): Promise<LlaveIntegracion> {
    const llave = await this.prisma.client.llaveIntegracion.findFirst({ where: { id, empresaId } });
    if (!llave) throw new NotFoundException('Llave no encontrada');
    return llave;
  }

  private vista(l: LlaveIntegracion, ahora: Date) {
    return {
      id: l.id,
      nombre: l.nombre,
      clave: l.clave,
      alcances: l.alcances.filter(esAlcanceLlave),
      creada: l.creada.toISOString(),
      expira: l.expira?.toISOString() ?? null,
      revocada: l.revocada?.toISOString() ?? null,
      ultimoUso: l.ultimoUso?.toISOString() ?? null,
      usos: l.usos,
      estado: llaveSinEfecto(l, ahora) ?? ('activa' as const),
    };
  }

  private auditar(u: UsuarioSesion, accion: string, id: number, antes: object | null, despues: object) {
    return this.prisma.client.auditoria.create({
      data: {
        empresaId: u.empresaId,
        usuarioId: u.id,
        accion,
        entidad: 'llave_integracion',
        entidadId: String(id),
        antes: antes ? JSON.parse(JSON.stringify(antes)) : undefined,
        despues: JSON.parse(JSON.stringify(despues)),
      },
    });
  }
}
