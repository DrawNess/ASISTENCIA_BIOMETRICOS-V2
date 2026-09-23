import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { TimelineModule } from 'primeng/timeline';
import { TextareaModule } from 'primeng/textarea';
import { DialogModule } from 'primeng/dialog';
import { AuthService } from '../../core/auth.service';
import { ApiService } from '../../core/api.service';
import {
  ESTADO_LABEL,
  TIPO_LABEL,
  severidadEstado,
  type MensajeDto,
  type PermisoDetalleDto,
  type PersonaDto,
} from './permiso-modelo';

/** Un escalon del recorrido, ya resuelto para pintar. */
interface Hito {
  titulo: string;
  quien: string | null;
  cuando: string | null;
  estado: 'hecho' | 'actual' | 'pendiente' | 'cortado';
  icono: string;
  detalle?: string;
}

/**
 * Pagina del permiso: la solicitud, por donde va y la conversacion de la
 * cadena. Es el documento que RRHH imprime como respaldo, asi que la hoja
 * impresa incluye el recorrido y el hilo, y esconde los controles (.no-print).
 */
@Component({
  selector: 'app-permiso-detalle',
  imports: [
    DatePipe,
    RouterLink,
    FormsModule,
    ButtonModule,
    TagModule,
    TimelineModule,
    TextareaModule,
    DialogModule,
  ],
  templateUrl: './permiso-detalle.html',
})
export class PermisoDetalle implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly route = inject(ActivatedRoute);

  /**
   * De la ruta /permisos/:id. Se lee con ActivatedRoute como el resto de las
   * paginas de detalle: el router de la app no tiene withComponentInputBinding.
   */
  readonly id = signal(this.route.snapshot.paramMap.get('id') ?? '');

  readonly permiso = signal<PermisoDetalleDto | null>(null);
  readonly cargando = signal(true);
  readonly enviandoMensaje = signal(false);
  readonly procesando = signal(false);
  readonly mensaje = signal('');
  readonly rechazando = signal(false);
  readonly motivoRechazo = signal('');

  readonly tipoLabel = TIPO_LABEL;
  readonly estadoLabel = ESTADO_LABEL;
  readonly severidad = severidadEstado;

  private readonly rol = computed(() => this.auth.rol());
  private readonly esGestor = computed(() => this.rol() === 'rrhh' || this.rol() === 'admin');

  readonly esMio = computed(() => {
    const p = this.permiso();
    const u = this.auth.usuario();
    return !!p && !!u && p.empleado.id === u.empleadoId;
  });

  /** Cerrado: ya no admite aprobar, rechazar ni cancelar. */
  readonly cerrado = computed(() => {
    const e = this.permiso()?.estado;
    return e === 'aprobado' || e === 'rechazado' || e === 'cancelado';
  });

  /** Puede resolver quien tiene la pelota en la etapa actual. */
  readonly puedeResolver = computed(() => {
    const p = this.permiso();
    if (!p || this.cerrado()) return false;
    if (this.esGestor()) return true;
    return this.rol() === 'jefe_area' && p.estado === 'solicitado';
  });

  readonly puedeCancelar = computed(() => !this.cerrado() && this.esMio());

  readonly dias = computed(() => {
    const p = this.permiso();
    if (!p) return 0;
    const ms = Date.parse(p.fechaHasta) - Date.parse(p.fechaDesde);
    const dias = Math.round(ms / 86_400_000) + 1;
    return p.medioDia && dias === 1 ? 0.5 : dias;
  });

  /** El recorrido, con la etapa 1 colapsada cuando el area no tiene jefe. */
  readonly hitos = computed<Hito[]>(() => {
    const p = this.permiso();
    if (!p) return [];
    const sinJefe = p.cadena.jefes.length === 0;
    const rechazadoEnJefe = p.estado === 'rechazado' && p.etapaRechazo === 'jefe';
    const rechazadoEnRrhh = p.estado === 'rechazado' && p.etapaRechazo === 'rrhh';
    const pasoJefe = p.estado === 'aprobado_jefe' || p.estado === 'aprobado';

    const hitos: Hito[] = [
      {
        titulo: 'Solicitud enviada',
        quien: this.nombre(p.solicitadoPor),
        cuando: p.creado,
        estado: 'hecho',
        icono: 'pi-send',
      },
    ];

    if (p.estado === 'cancelado') {
      hitos.push({
        titulo: 'Cancelado por el solicitante',
        quien: this.nombre(p.solicitadoPor),
        cuando: null,
        estado: 'cortado',
        icono: 'pi-ban',
      });
      return hitos;
    }

    if (sinJefe) {
      hitos.push({
        titulo: 'Jefe de area',
        quien: null,
        cuando: null,
        estado: 'hecho',
        icono: 'pi-forward',
        detalle: 'El area no tiene jefe: pasa directo a RRHH',
      });
    } else {
      hitos.push({
        titulo: 'Jefe de area',
        quien: p.aprobadoJefePor
          ? this.nombre(p.aprobadoJefePor)
          : p.cadena.jefes.map((j) => this.nombre(j)).join(' · '),
        cuando: p.aprobadoJefeEn,
        estado: rechazadoEnJefe
          ? 'cortado'
          : pasoJefe
            ? 'hecho'
            : p.estado === 'solicitado'
              ? 'actual'
              : 'pendiente',
        icono: rechazadoEnJefe ? 'pi-times' : 'pi-user-edit',
        detalle: rechazadoEnJefe ? (p.rechazoMotivo ?? undefined) : undefined,
      });
    }

    hitos.push({
      titulo: 'RRHH',
      quien: p.aprobadoRrhhPor
        ? this.nombre(p.aprobadoRrhhPor)
        : p.cadena.rrhh.map((r) => this.nombre(r)).join(' · '),
      cuando: p.aprobadoRrhhEn,
      estado: rechazadoEnRrhh
        ? 'cortado'
        : p.estado === 'aprobado'
          ? 'hecho'
          : rechazadoEnJefe
            ? 'pendiente'
            : pasoJefe || sinJefe
              ? 'actual'
              : 'pendiente',
      icono: rechazadoEnRrhh ? 'pi-times' : 'pi-verified',
      detalle: rechazadoEnRrhh ? (p.rechazoMotivo ?? undefined) : undefined,
    });

    if (p.estado !== 'rechazado') {
      hitos.push({
        titulo: 'Permiso aprobado',
        quien: null,
        cuando: p.aprobadoRrhhEn,
        estado: p.estado === 'aprobado' ? 'hecho' : 'pendiente',
        icono: 'pi-check-circle',
        detalle: p.estado === 'aprobado' ? 'Figura en la ficha de asistencia' : undefined,
      });
    }
    return hitos;
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.permiso.set(await this.api.get<PermisoDetalleDto>(`/permisos/${this.id()}`));
    } catch {
      this.toast.add({
        severity: 'error',
        summary: 'No se pudo abrir',
        detail: 'El permiso no existe o no es tuyo ni de tu area',
      });
    } finally {
      this.cargando.set(false);
    }
  }

  nombre(u: PersonaDto | null): string {
    if (!u) return '';
    return u.nombreCompleto?.trim() || u.email;
  }

  iniciales(u: PersonaDto | null): string {
    const partes = this.nombre(u)
      .split(/[\s.@]+/)
      .filter(Boolean);
    return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase() || '?';
  }

  /** Marca el mensaje propio para distinguirlo en el hilo. */
  esPropio(m: MensajeDto): boolean {
    return m.usuario.email === this.auth.usuario()?.email;
  }

  claseHito(h: Hito): string {
    if (h.estado === 'hecho') return 'bg-gx-success text-white';
    if (h.estado === 'actual') return 'bg-gx-warn text-white';
    if (h.estado === 'cortado') return 'bg-gx-danger text-white';
    return 'bg-gx-border-soft text-gx-muted';
  }

  async enviarMensaje(): Promise<void> {
    const cuerpo = this.mensaje().trim();
    if (!cuerpo) return;
    this.enviandoMensaje.set(true);
    try {
      await this.api.post(`/permisos/${this.id()}/mensajes`, { cuerpo });
      this.mensaje.set('');
      await this.cargar();
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg ?? 'No se pudo enviar' });
    } finally {
      this.enviandoMensaje.set(false);
    }
  }

  async aprobar(): Promise<void> {
    await this.accion('aprobar', {}, 'Permiso aprobado');
  }

  async confirmarRechazo(): Promise<void> {
    const motivo = this.motivoRechazo().trim();
    if (motivo.length < 3) return;
    await this.accion('rechazar', { motivo }, 'Permiso rechazado');
    this.rechazando.set(false);
    this.motivoRechazo.set('');
  }

  async cancelar(): Promise<void> {
    await this.accion('cancelar', {}, 'Solicitud cancelada');
  }

  private async accion(ruta: string, body: object, ok: string): Promise<void> {
    this.procesando.set(true);
    try {
      await this.api.post(`/permisos/${this.id()}/${ruta}`, body);
      this.toast.add({ severity: 'success', summary: ok });
      await this.cargar();
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg ?? 'No se pudo procesar' });
    } finally {
      this.procesando.set(false);
    }
  }

  imprimir(): void {
    window.print();
  }
}
