import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { config } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { ClienteFcm } from './fcm';
import { textoDeAviso } from './textos-aviso';
import { AvisosService, permiteAviso } from './avisos.service';

/** Cada cuanto se mira si hay avisos nuevos que mandar. */
const CADA_MS = 10_000;
const LOTE = 200;

/**
 * Push al celular (ADR-077): cada aviso de la campanita (`notificacion_outbox`,
 * canal inapp, estado enviado) sale tambien por Firebase a los celulares de
 * esa persona que tienen token. No hay que tocar cada servicio que crea
 * avisos: este planificador toma los que no tienen `pushEnviado`. Sin
 * `FIREBASE_CREDENCIALES` en el .env, no hace nada.
 */
@Injectable()
export class PushService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Push');
  private cliente: ClienteFcm | null = null;
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private corriendo = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly avisos: AvisosService,
  ) {}

  onModuleInit(): void {
    const ruta = config.firebaseCredenciales;
    if (!ruta) {
      this.log.warn('Push apagado: FIREBASE_CREDENCIALES no está en el .env');
      return;
    }
    try {
      this.cliente = ClienteFcm.desdeArchivo(ruta);
    } catch (e) {
      this.log.error(`Push apagado: ${(e as Error).message}`);
      return;
    }
    this.log.log(`Push prendido (proyecto ${this.cliente.proyecto})`);
    this.temporizador = setInterval(() => void this.tick(), CADA_MS);
    void this.tick();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  get prendido(): boolean {
    return this.cliente !== null;
  }

  /** Manda por Firebase los avisos de la campanita que todavia no salieron. */
  async tick(): Promise<number> {
    if (!this.cliente || this.corriendo) return 0;
    this.corriendo = true;
    try {
      const avisos = await this.prisma.client.notificacionOutbox.findMany({
        where: { canal: 'inapp', estado: 'enviado', pushEnviado: null, usuarioId: { not: null } },
        orderBy: { id: 'asc' },
        take: LOTE,
        select: { id: true, usuarioId: true, plantilla: true, payload: true },
      });
      if (avisos.length === 0) return 0;
      const usuarios = [...new Set(avisos.map((a) => a.usuarioId!))];
      const celulares = await this.prisma.client.celular.findMany({
        where: { usuarioId: { in: usuarios }, pushToken: { not: null }, estado: { not: 'revocado' } },
        select: { id: true, usuarioId: true, pushToken: true },
      });
      // Lo que cada persona apago en Configuracion → Notificaciones no sale al celular (ADR-092).
      const avisosPor = await this.avisos.deUsuarios(usuarios);
      const porUsuario = new Map<number, typeof celulares>();
      for (const c of celulares) {
        const lista = porUsuario.get(c.usuarioId) ?? [];
        lista.push(c);
        porUsuario.set(c.usuarioId, lista);
      }
      let enviados = 0;
      const muertos = new Set<number>();
      for (const a of avisos) {
        const prefs = avisosPor.get(a.usuarioId!);
        if (prefs && !permiteAviso(prefs, a.plantilla)) continue;
        const texto = textoDeAviso(a.plantilla, a.payload);
        for (const c of porUsuario.get(a.usuarioId!) ?? []) {
          if (muertos.has(c.id)) continue;
          const r = await this.cliente.enviar(c.pushToken!, {
            titulo: texto.titulo,
            cuerpo: texto.cuerpo,
            datos: { plantilla: a.plantilla, avisoId: String(a.id), ...(texto.ruta ? { ruta: texto.ruta } : {}) },
          });
          if (r.ok) enviados++;
          else if (r.codigo === 'token_invalido') muertos.add(c.id);
          else this.log.warn(`Push al celular ${c.id} falló: ${r.detalle}`);
        }
      }
      await this.prisma.client.notificacionOutbox.updateMany({
        where: { id: { in: avisos.map((a) => a.id) } },
        data: { pushEnviado: new Date() },
      });
      // El celular ya no tiene la app (o cambio el token): se olvida hasta que vuelva a entrar.
      if (muertos.size > 0) {
        await this.prisma.client.celular.updateMany({ where: { id: { in: [...muertos] } }, data: { pushToken: null, pushActualizado: new Date() } });
      }
      if (enviados > 0) this.log.log(`${enviados} push enviado(s) por ${avisos.length} aviso(s)`);
      return enviados;
    } catch (e) {
      this.log.error(`Push: ${(e as Error).message}`);
      return 0;
    } finally {
      this.corriendo = false;
    }
  }
}
