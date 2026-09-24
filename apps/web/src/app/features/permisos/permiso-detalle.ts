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
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { CheckboxModule } from 'primeng/checkbox';
import { AuthService } from '../../core/auth.service';
import { ApiService } from '../../core/api.service';
import {
  CAMPO_LABEL,
  ESTADO_LABEL,
  TIPOS_PERMISO,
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
    SelectModule,
    DatePickerModule,
    CheckboxModule,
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

  // Correccion de RRHH
  readonly corrigiendo = signal(false);
  readonly nuevoTipo = signal<string>('');
  readonly nuevoDesde = signal<Date | null>(null);
  readonly nuevoHasta = signal<Date | null>(null);
  readonly nuevoMedioDia = signal(false);
  readonly razonCorreccion = signal('');

  readonly tipos = TIPOS_PERMISO;
  readonly campoLabel = CAMPO_LABEL;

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
    return p.puedoAprobarEtapa1 ?? (this.rol() === 'jefe_area' && p.estado === 'solicitado');
  });

  readonly puedeCancelar = computed(() => !this.cerrado() && this.esMio());

  /**
   * Solo RRHH corrige, y no tiene sentido corregir algo rechazado o cancelado.
   * Un permiso ya aprobado si se corrige: es justo cuando se descubre que el
   * dia iba a cuenta de vacacion y no con goce.
   */
  readonly puedeCorregir = computed(() => {
    const e = this.permiso()?.estado;
    return this.esGestor() && e !== undefined && e !== 'rechazado' && e !== 'cancelado';
  });

  /** Si alguna correccion toco el tipo, cual era el original. */
  readonly tipoCorregido = computed<string | null>(() => {
    for (const c of this.permiso()?.correcciones ?? []) {
      const cambio = c.cambios.find((x) => x.campo === 'tipo');
      if (cambio) return String(cambio.antes);
    }
    return null;
  });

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
    // Sin nadie que aprobara la etapa 1 (ni quedo alguien que la aprobo), no se dibuja.
    const sinJefe = p.cadena.jefes.length === 0 && !p.aprobadoJefePor;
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
        titulo: p.cadena.etapa ?? (p.cadena.apruebaVia ? `Jefe de ${p.cadena.apruebaVia.nombre}` : 'Jefe de area'),
        quien: null,
        cuando: null,
        estado: 'hecho',
        icono: 'pi-forward',
        detalle: 'Nadie arriba con usuario para aprobar: pasa directo a RRHH',
      });
    } else {
      hitos.push({
        titulo: p.cadena.etapa ?? (p.cadena.apruebaVia ? `Jefe de ${p.cadena.apruebaVia.nombre}` : 'Jefe de area'),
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

  /** Abre el dialogo ya cargado con lo que hay: RRHH corrige, no reescribe. */
  abrirCorreccion(): void {
    const p = this.permiso();
    if (!p) return;
    this.nuevoTipo.set(p.tipo);
    this.nuevoDesde.set(desdeIso(p.fechaDesde));
    this.nuevoHasta.set(desdeIso(p.fechaHasta));
    this.nuevoMedioDia.set(p.medioDia);
    this.razonCorreccion.set('');
    this.corrigiendo.set(true);
  }

  async confirmarCorreccion(): Promise<void> {
    const p = this.permiso();
    const razon = this.razonCorreccion().trim();
    if (!p || razon.length < 3) return;

    // Solo se manda lo que cambio: el backend rechaza una correccion vacia.
    const cambios: Record<string, unknown> = { razon };
    if (this.nuevoTipo() !== p.tipo) cambios['tipo'] = this.nuevoTipo();
    const desde = this.nuevoDesde();
    const hasta = this.nuevoHasta();
    if (desde && aIso(desde) !== p.fechaDesde.slice(0, 10)) cambios['fechaDesde'] = aIso(desde);
    if (hasta && aIso(hasta) !== p.fechaHasta.slice(0, 10)) cambios['fechaHasta'] = aIso(hasta);
    if (this.nuevoMedioDia() !== p.medioDia) cambios['medioDia'] = this.nuevoMedioDia();

    if (Object.keys(cambios).length === 1) {
      this.toast.add({ severity: 'warn', summary: 'No cambiaste nada' });
      return;
    }
    await this.accion('corregir', cambios, 'Correccion guardada');
    this.corrigiendo.set(false);
  }

  /** Como mostrar el antes/despues de cada campo corregido. */
  valor(campo: string, v: unknown): string {
    if (v === null || v === undefined || v === '') return '—';
    if (campo === 'tipo') return TIPO_LABEL[String(v)] ?? String(v);
    if (campo === 'medioDia') return v ? 'Si' : 'No';
    if (campo === 'fechaDesde' || campo === 'fechaHasta') {
      const [a, m, d] = [String(v).slice(0, 4), String(v).slice(5, 7), String(v).slice(8, 10)];
      return `${d}/${m}/${a}`;
    }
    return String(v);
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

  /** Folio del documento: correlativo del permiso, con ceros a la izquierda. */
  folio(): string {
    return String(this.permiso()?.id ?? 0).padStart(6, '0');
  }

  hoy(): Date {
    return new Date();
  }

  /** La columna "Resultado" del cuadro de tramite, en lenguaje de documento. */
  resultadoHito(h: Hito): string {
    if (h.estado === 'cortado') return 'Rechazado';
    if (h.estado === 'hecho') return 'Conforme';
    if (h.estado === 'actual') return 'En revision';
    return 'Pendiente';
  }

  /**
   * Los casilleros de firma de la hoja. Si una etapa ya se resolvio va el
   * nombre y la fecha impresos; si no, queda el casillero en blanco para
   * firmar a mano.
   */
  firmas(): { rol: string; nombre: string; fecha: string }[] {
    const p = this.permiso();
    if (!p) return [];
    const f = (d: string | null): string => (d ? fechaCorta(d) : 'Fecha: ____ / ____ / ________');
    const casilleros = [
      { rol: 'Solicitante', nombre: p.empleado.nombre, fecha: fechaCorta(p.creado) },
    ];
    // Sin jefe de area esa firma no existe: no se imprime un casillero vacio
    // que nadie va a firmar.
    if (p.cadena.jefes.length > 0 || p.aprobadoJefePor) {
      casilleros.push({
        rol: p.cadena.etapa ?? 'Jefe de area',
        nombre: p.aprobadoJefePor
          ? this.nombre(p.aprobadoJefePor)
          : p.cadena.jefes.map((j) => this.nombre(j)).join(' / '),
        fecha: f(p.aprobadoJefeEn),
      });
    }
    casilleros.push({
      rol: 'Recursos Humanos',
      nombre: p.aprobadoRrhhPor ? this.nombre(p.aprobadoRrhhPor) : '',
      fecha: f(p.aprobadoRrhhEn),
    });
    return casilleros;
  }

  imprimir(): void {
    window.print();
  }
}

function fechaCorta(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/** Las fechas del permiso son dias sin hora: se arman en local para el picker. */
function desdeIso(iso: string): Date {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(a ?? 0, (m ?? 1) - 1, d ?? 1);
}

function aIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
