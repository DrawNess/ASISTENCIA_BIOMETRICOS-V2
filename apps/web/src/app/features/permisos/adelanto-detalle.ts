import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, UpperCasePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../core/api.service';
import { Avatar } from '../../core/avatar';
import { bs, estiloAdelanto, montoTexto, pillAdelanto, type AdelantoDto } from './adelanto-vista';
import { enBase64, fotoDeHoja } from './archivo-firmado';
import { diaMes, diaMesHora } from './permiso-vista';

/** GET /adelantos/:id */
interface DetalleAdelanto extends Omit<AdelantoDto, 'debe' | 'limite'> {
  debe: number | null;
  limite: { entra: boolean; motivo: string | null; tope?: number; disponible?: number } | null;
  descuentos: Array<{ mes: string; monto: number; documento: string | null; estado: string }>;
  /** El estado de cuenta (ADR-064). */
  cuenta: {
    filas: Array<{
      tipo: 'pago' | 'cuota_mandada' | 'cuota_descontada' | 'devolucion' | 'cuota_fuera';
      fecha: string;
      monto: number;
      mes: string | null;
      documento: string | null;
      /** El asiento del ERP (ADR-101): CE o CI del pago o la devolución, CT de la planilla. */
      comprobante: string | null;
      detalle: string | null;
      efecto: number;
      saldo: number;
    }>;
    pagado: number;
    descontado: number;
    devueltoEnCaja: number;
    programado: number;
    debe: number;
    /** Si cuadra con lo que dice el adelanto; si no, hay algo que revisar. */
    cuadra: boolean;
  };
  puede: {
    aprobar: boolean;
    rechazar: boolean;
    cancelar: boolean;
    marcarPagado: boolean;
    marcarDescontado: boolean;
    /** RR.HH. responde lo que observó Tesorería (ADR-068, ADR-101). */
    responder: boolean;
    /** El recibo para firmar al recibir la plata. */
    recibo: boolean;
    /** Subir (o cambiar) la carta firmada: quien lo pidió, o RR.HH. con la de papel (ADR-102). */
    subirCarta: boolean;
  };
  /** Lo que el recibo necesita de la ficha; el carnet va en blanco (vive en el ERP). */
  recibo: { pin: string; sucursal: string; cargo: string | null; montoLetras: string } | null;
  /** Lo que la carta para firmar necesita (ADR-102); null para quien no la descarga. */
  paraLaCarta: {
    ciudad: string;
    fecha: string;
    empresa: string;
    /** El anticipo va al Jefe de RRHH; el préstamo (null), a la empresa. */
    destinatario: { nombre: string | null; cargo: string } | null;
    /** Por que va al cargo sin nombre (nadie o varios con el cargo en el ERP). */
    avisoDestinatario: string | null;
    ci: string | null;
    montoLetras: string;
    cuotas: Array<{ numero: number; mes: string; monto: number }>;
  } | null;
  /** El pago de Tesorería con su asiento (ADR-101); null mientras no se pague. */
  pago: { fecha: string; monto: number; documento: string | null; comprobante: string | null; desde: string | null; referencia: string | null } | null;
  /** La próxima cuota por descontar, como la da el ERP; null sin saldo. */
  proximaCuota: { mes: string; monto: number } | null;
}

interface Hito {
  titulo: string;
  quien: string;
  cuando: string;
  estado: 'hecho' | 'actual' | 'pendiente' | 'cortado';
  detalle?: string;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Como dice el ERP el estado del Employee Advance, en palabras. */
const ESTADO_ERP: Record<string, string> = {
  Unpaid: 'sin pagar',
  'Partially Paid': 'pagado en parte',
  Paid: 'pagado',
  Returned: 'descontado',
  Claimed: 'rendido',
  Cancelled: 'anulado',
  Borrado: 'ya no está',
};

/**
 * Un anticipo o préstamo en Solicitudes (ADR-063), con el diseño del detalle
 * de permisos: el recorrido (pedido, RR.HH., pagado por Tesorería con su
 * asiento, descontado), el motivo, lo que se descontó en cada planilla y, para
 * RR.HH., si entra en el tope. Lo aprobado por RR.HH. va directo a Tesorería
 * (ADR-101); si lo observa, RR.HH. responde aquí, y desde que está en el ERP
 * sale el recibo que se firma al recibir la plata (ADR-068).
 */
@Component({
  selector: 'app-adelanto-detalle',
  imports: [RouterLink, DatePipe, UpperCasePipe, ButtonModule, DialogModule, InputTextModule, Avatar],
  templateUrl: './adelanto-detalle.html',
})
export class AdelantoDetalle implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly a = signal<DetalleAdelanto | null>(null);
  readonly cargando = signal(true);
  readonly noEncontrado = signal(false);
  readonly procesando = signal(false);
  readonly confirmandoAprobacion = signal(false);
  readonly rechazando = signal(false);
  readonly motivoRechazo = signal('');
  readonly respondiendo = signal(false);
  readonly respuesta = signal('');
  /** Que va al papel: el recibo (ADR-068) o la carta para firmar (ADR-102). */
  readonly imprimiendo = signal<'recibo' | 'carta'>('recibo');
  readonly subiendoCarta = signal(false);

  /** La carta firmada, para verla en otra pestaña (con ?v= para no ver una vieja). */
  readonly urlCarta = computed(() => {
    const a = this.a();
    return a?.carta ? `/api/v1/adelantos/${a.id}/carta?v=${encodeURIComponent(a.carta.subidaEn)}` : null;
  });

  readonly bs = bs;
  readonly montoTexto = montoTexto;

  readonly estilo = computed(() => estiloAdelanto(this.a() ?? { cuotas: 1 }));
  readonly pill = computed(() => {
    const a = this.a();
    return a ? pillAdelanto(a.estado, a.puede.aprobar, a.erp?.contabilidad, !a.carta) : null;
  });

  /** Pedido → RR.HH. → Pagado → Descontado, con quién y cuándo. */
  readonly recorrido = computed<Hito[]>(() => {
    const a = this.a();
    if (!a) return [];
    const hitos: Hito[] = [{ titulo: 'Pedido', quien: a.empleado.nombre, cuando: diaMesHora(a.creado), estado: 'hecho' }];
    if (a.estado === 'cancelado') {
      hitos.push({ titulo: 'Cancelado', quien: a.empleado.nombre, cuando: '', estado: 'cortado' });
      return hitos;
    }
    const resuelto = a.resueltoEn ? diaMesHora(a.resueltoEn) : '';
    if (a.estado === 'rechazado') {
      hitos.push({ titulo: 'Rechazado', quien: a.resueltoPor ?? 'RR.HH.', cuando: resuelto, estado: 'cortado', detalle: a.rechazoMotivo ?? undefined });
      return hitos;
    }
    hitos.push(
      a.estado === 'solicitado'
        ? { titulo: 'RR.HH.', quien: 'Lo revisa', cuando: 'Esperando', estado: 'actual' }
        : { titulo: 'Aprobado', quien: a.resueltoPor ?? 'RR.HH.', cuando: resuelto, estado: 'hecho' },
    );
    // Lo aprobado va directo a Tesorería (ADR-101); si lo observa o lo rechaza en el ERP, queda en el camino (ADR-068)
    const c = a.erp?.contabilidad;
    if (a.estado === 'anulado') {
      hitos.push(
        c === 'Rechazado'
          ? { titulo: 'Rechazado', quien: 'Tesorería', cuando: '', estado: 'cortado', detalle: a.erp?.nota ?? undefined }
          : { titulo: 'Anulado', quien: 'En el ERP', cuando: '', estado: 'cortado' },
      );
      return hitos;
    }
    const pagado = a.estado === 'pagado' || a.estado === 'descontado';
    const observado = c === 'Observado';
    const r = a.erp?.respuesta;
    if (c && !pagado) {
      // Lo observó y RR.HH. ya respondió: la observación y la respuesta quedan en el camino
      if (!observado && r) {
        hitos.push(
          { titulo: 'Observado', quien: 'Tesorería', cuando: '', estado: 'hecho', detalle: a.erp?.nota ?? undefined },
          { titulo: 'Respondido', quien: r.por, cuando: r.en ? diaMesHora(r.en) : '', estado: 'hecho', detalle: r.texto },
        );
      }
      if (observado) hitos.push({ titulo: 'Observado', quien: 'Tesorería', cuando: 'Responde RR.HH.', estado: 'actual', detalle: a.erp?.nota ?? undefined });
    }
    // El pago con su asiento (ADR-101): el comprobante, o el documento de pago si el ERP no lo da. El ERP da solo el día.
    const pago = a.cuenta.filas.find((m) => m.tipo === 'pago');
    const asiento = pago?.comprobante ?? pago?.documento;
    hitos.push({
      titulo: 'Pagado',
      quien: pagado && asiento ? `Tesorería · ${asiento}` : 'Tesorería',
      cuando: pagado ? (a.pagadoEn ? diaMes(a.pagadoEn) : 'Pagado') : a.estado === 'aprobado' && !observado ? 'Falta pagar' : '',
      estado: pagado ? 'hecho' : a.estado === 'aprobado' && !observado ? 'actual' : 'pendiente',
    });
    hitos.push({
      titulo: 'Descontado',
      quien: a.cuotas > 1 ? `En ${a.cuotas} cuotas` : 'En la planilla',
      cuando:
        a.estado === 'descontado'
          ? a.descontadoEn
            ? diaMesHora(a.descontadoEn)
            : 'Descontado'
          : a.estado === 'pagado'
            ? `${bs(a.devuelto)} de ${bs(a.monto)}`
            : '',
      estado: a.estado === 'descontado' ? 'hecho' : a.estado === 'pagado' ? 'actual' : 'pendiente',
    });
    return hitos;
  });

  /** Como se llama cada movimiento en el estado de cuenta; uno que no esté aquí sale con su clave. */
  readonly nombreMovimiento: Partial<Record<string, string>> = {
    pago: 'Pago',
    cuota_mandada: 'Cuota mandada a la planilla',
    cuota_descontada: 'Descontado en la boleta',
    devolucion: 'Devolución en caja',
    cuota_fuera: 'Quedó fuera de la boleta',
  };

  /** "6 oct 2026" (un momento: fecha local). */
  fechaCorta(iso: string): string {
    const f = new Date(iso);
    return `${f.getDate()} ${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][f.getMonth()]} ${f.getFullYear()}`;
  }

  /** "octubre 2026" */
  mes(m: string): string {
    const [a, n] = m.split('-').map(Number) as [number, number];
    return `${MESES[n - 1]} ${a}`;
  }

  /** La nota de Tesorería sin su punto final: la frase sigue después de las comillas. */
  notaSinPunto(): string {
    return (this.a()?.erp?.nota ?? 'sin nota').replace(/[.\s]+$/, '');
  }

  textoErp(): string {
    const a = this.a();
    if (!a?.erp) return 'Solo en la app';
    if (a.erp.documento) return `${a.erp.documento} · ${ESTADO_ERP[a.erp.estado ?? ''] ?? a.erp.estado ?? ''}`;
    if (a.erp.envio === 'error') return 'El ERP no lo aceptó';
    return 'En cola para el ERP';
  }

  async ngOnInit(): Promise<void> {
    await this.cargar();
    // "Descargar la carta" de la app llega con ?imprimir=carta (ADR-102): la misma carta del botón.
    if (this.ruta.snapshot.queryParamMap.get('imprimir') === 'carta' && this.a()?.paraLaCarta) {
      await this.router.navigate([], { relativeTo: this.ruta, queryParams: { imprimir: null }, replaceUrl: true });
      setTimeout(() => this.descargarCarta(), 300);
    }
  }

  async cargar(): Promise<void> {
    try {
      this.a.set(await this.api.get<DetalleAdelanto>(`/adelantos/${this.ruta.snapshot.paramMap.get('id')}`));
    } catch {
      this.noEncontrado.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  async accion(ruta: string, body: object, ok: string): Promise<void> {
    const a = this.a();
    if (!a) return;
    this.procesando.set(true);
    try {
      await this.api.post(`/adelantos/${a.id}/${ruta}`, body);
      this.toast.add({ severity: 'success', summary: ok });
      this.confirmandoAprobacion.set(false);
      this.rechazando.set(false);
      await this.cargar();
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'No se pudo', detail: msg ?? 'Intenta de nuevo' });
    } finally {
      this.procesando.set(false);
    }
  }

  aprobar(): Promise<void> {
    return this.accion('aprobar', {}, (this.a()?.cuotas ?? 1) > 1 ? 'Préstamo aprobado' : 'Anticipo aprobado');
  }

  rechazar(): Promise<void> {
    if (this.motivoRechazo().trim().length < 3) {
      this.toast.add({ severity: 'warn', summary: 'Escribe por qué se rechaza' });
      return Promise.resolve();
    }
    return this.accion('rechazar', { motivo: this.motivoRechazo().trim() }, 'Rechazado');
  }

  cancelar(): Promise<void> {
    return this.accion('cancelar', {}, 'Pedido cancelado');
  }

  marcar(estado: 'pagado' | 'descontado'): Promise<void> {
    return this.accion('marcar', { estado }, estado === 'pagado' ? 'Marcado como pagado' : 'Marcado como descontado');
  }

  async responder(): Promise<void> {
    if (this.respuesta().trim().length < 5) {
      this.toast.add({ severity: 'warn', summary: 'Escribe la respuesta para Tesorería' });
      return;
    }
    await this.accion('responder', { respuesta: this.respuesta().trim() }, 'Respuesta enviada a Tesorería');
    if (this.a()?.erp?.contabilidad !== 'Observado') this.respondiendo.set(false);
  }

  // ---------- el recibo (ADR-068) ----------

  hoy(): Date {
    return new Date();
  }

  imprimirRecibo(): void {
    this.imprimiendo.set('recibo');
    setTimeout(() => window.print(), 50);
  }

  // ---------- la carta firmada (ADR-102) ----------

  /** La carta para firmar: se imprime o se guarda en PDF desde el navegador. */
  descargarCarta(): void {
    this.imprimiendo.set('carta');
    setTimeout(() => {
      window.print();
      this.imprimiendo.set('recibo');
    }, 50);
  }

  /** Sube la carta firmada: un PDF tal cual, o una foto achicada. */
  async subirCarta(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    const a = this.a();
    if (!archivo || !a) return;
    if (archivo.type === 'application/pdf' && archivo.size > 5 * 1024 * 1024) {
      this.toast.add({ severity: 'warn', summary: 'El PDF pesa mucho', detail: 'Puede pesar hasta 5 MB' });
      return;
    }
    this.subiendoCarta.set(true);
    try {
      const carta = archivo.type === 'application/pdf' ? await enBase64(archivo) : await fotoDeHoja(archivo);
      await this.api.put(`/adelantos/${a.id}/carta`, { ...carta, nombre: archivo.name });
      this.toast.add({ severity: 'success', summary: 'Carta enviada', detail: a.puede.aprobar ? 'Ya lo puedes aprobar' : 'RR.HH. ya lo puede aprobar' });
      await this.cargar();
    } catch (err) {
      const msg = err instanceof HttpErrorResponse ? err.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'No se pudo enviar', detail: msg ?? 'Prueba con un PDF o con otra foto' });
    } finally {
      this.subiendoCarta.set(false);
    }
  }

  /** '2026-11-03' → "3 de noviembre de 2026" */
  fechaLarga(f: string): string {
    const [a, m, d] = f.split('-').map(Number) as [number, number, number];
    return `${d} de ${MESES[m - 1]} de ${a}`;
  }

  /** '2026-11' → "NOVIEMBRE" (el mes del anticipo, como en el modelo de la carta). */
  mesMayus(m: string): string {
    return (MESES[Number(m.slice(5, 7)) - 1] ?? '').toUpperCase();
  }

  /** "Anticipo de sueldo" / "Préstamo al personal en 3 cuotas". */
  queEs(a: DetalleAdelanto): string {
    return a.cuotas > 1 ? `Préstamo al personal en ${a.cuotas} cuotas mensuales` : 'Anticipo de sueldo';
  }

  /** La fila "ERP" del recibo: lo aprobado va directo a Tesorería (ADR-101). */
  textoContabilidad(a: DetalleAdelanto): string {
    if (!a.erp?.documento) return 'Sin ERP: lo marca RR.HH.';
    if (a.estado === 'aprobado') return `En Tesorería para pagar (${a.erp.documento})`;
    return `Pagado por Tesorería (${a.erp.documento}): copia`;
  }

  /** Cómo se descuenta, en palabras del recibo. */
  comoSeDescuenta(a: DetalleAdelanto): string {
    if (a.cuotas <= 1) return 'entero, en la planilla del mes en que lo recibo';
    const ultima = a.ultima !== a.cuota ? ` (la última de ${bs(a.ultima)})` : '';
    return `en ${a.cuotas} cuotas mensuales de ${bs(a.cuota)}${ultima}, desde la planilla del mes en que lo recibo`;
  }
}
