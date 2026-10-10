import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../core/api.service';
import { bs, estiloAdelanto, montoTexto, pillAdelanto, type AdelantoDto } from './adelanto-vista';
import { diaMesHora, fotoEmpleado } from './permiso-vista';
import { iniciales } from '../vacaciones/vacaciones-modelo';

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
  puede: { aprobar: boolean; rechazar: boolean; cancelar: boolean; marcarPagado: boolean; marcarDescontado: boolean };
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
 * de permisos: el recorrido (pedido, RR.HH., pagado, descontado), el motivo,
 * lo que se descontó en cada planilla y, para RR.HH., si entra en el tope.
 */
@Component({
  selector: 'app-adelanto-detalle',
  imports: [RouterLink, ButtonModule, DialogModule, InputTextModule],
  templateUrl: './adelanto-detalle.html',
})
export class AdelantoDetalle implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly ruta = inject(ActivatedRoute);

  readonly a = signal<DetalleAdelanto | null>(null);
  readonly cargando = signal(true);
  readonly noEncontrado = signal(false);
  readonly procesando = signal(false);
  readonly confirmandoAprobacion = signal(false);
  readonly rechazando = signal(false);
  readonly motivoRechazo = signal('');
  readonly sinFoto = signal(false);

  readonly bs = bs;
  readonly montoTexto = montoTexto;
  readonly foto = fotoEmpleado;
  readonly iniciales = iniciales;

  readonly estilo = computed(() => estiloAdelanto(this.a() ?? { cuotas: 1 }));
  readonly pill = computed(() => {
    const a = this.a();
    return a ? pillAdelanto(a.estado, a.puede.aprobar, a.erp?.contabilidad) : null;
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
    // Contabilidad lo acepta, lo observa o lo rechaza en el ERP antes de pagarlo (ADR-068)
    const c = a.erp?.contabilidad;
    if (a.estado === 'anulado') {
      hitos.push(
        c === 'Rechazado'
          ? { titulo: 'Rechazado', quien: 'Contabilidad', cuando: '', estado: 'cortado', detalle: a.erp?.nota ?? undefined }
          : { titulo: 'Anulado', quien: 'En el ERP', cuando: '', estado: 'cortado' },
      );
      return hitos;
    }
    const pagado = a.estado === 'pagado' || a.estado === 'descontado';
    if (c && !pagado)
      hitos.push(
        c === 'Aprobado'
          ? { titulo: 'Aceptado', quien: 'Contabilidad', cuando: '', estado: 'hecho' }
          : c === 'Observado'
            ? { titulo: 'Observado', quien: 'Contabilidad', cuando: 'Esperando', estado: 'actual', detalle: a.erp?.nota ?? undefined }
            : { titulo: 'Contabilidad', quien: 'Lo revisa', cuando: 'Esperando', estado: 'actual' },
      );
    hitos.push({
      titulo: 'Pagado',
      quien: a.erp?.documento ? `Finanzas · ${a.erp.documento}` : 'Finanzas',
      cuando: pagado ? (a.pagadoEn ? diaMesHora(a.pagadoEn) : 'Pagado') : a.estado === 'aprobado' && (!c || c === 'Aprobado') ? 'Falta pagar' : '',
      estado: pagado ? 'hecho' : a.estado === 'aprobado' && (!c || c === 'Aprobado') ? 'actual' : 'pendiente',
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

  /** Como se llama cada movimiento en el estado de cuenta. */
  readonly nombreMovimiento: Record<string, string> = {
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

  textoErp(): string {
    const a = this.a();
    if (!a?.erp) return 'Solo en la app';
    if (a.erp.documento) return `${a.erp.documento} · ${ESTADO_ERP[a.erp.estado ?? ''] ?? a.erp.estado ?? ''}`;
    if (a.erp.envio === 'error') return 'El ERP no lo aceptó';
    return 'En cola para el ERP';
  }

  async ngOnInit(): Promise<void> {
    await this.cargar();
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
}
