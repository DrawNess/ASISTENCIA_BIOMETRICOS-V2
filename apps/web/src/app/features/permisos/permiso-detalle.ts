import { ChangeDetectorRef, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink, type Params } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { CheckboxModule } from 'primeng/checkbox';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { TextareaModule } from 'primeng/textarea';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { MenuModule } from 'primeng/menu';
import type { MenuItem } from 'primeng/api';
import { textoDuracion, textoHoras } from '@asistencia/shared';
import { AuthService } from '../../core/auth.service';
import { Calificacion, esAprobacionFinal } from './calificacion';
import { ApiService } from '../../core/api.service';
import { Avatar, fotoDe } from '../../core/avatar';
import { CalendarioRango } from '../../core/calendario-rango';
import {
  CAMPO_LABEL,
  ESTADO_LABEL,
  TIPOS_PERMISO,
  TIPO_LABEL,
  diasDeAnticipacion,
  faseRrhh,
  type MensajeDto,
  type PermisoDetalleDto,
  type PersonaDto,
} from './permiso-modelo';
import {
  NOMBRE_TIPO,
  TIPOS_QUE_DESCUENTAN,
  cuandoPermiso,
  diaCorto,
  diaLargo,
  duracionFormal,
  horasFormal,
  diaMesHora,
  diasCorridos,
  duracion,
  estiloTipo,
  haceCuanto,
  mesLargo,
  nombreSucursal,
  pillEstado,
  rangoFechas,
} from './permiso-vista';
import { dias as diasTexto } from '../vacaciones/vacaciones-modelo';
import { enBase64, fotoDeHoja } from './archivo-firmado';

/** Un escalon del recorrido, ya resuelto para pintar. */
interface Hito {
  /** Qué escalón es, para la vista horizontal. rrhh es la confirmación (ADR-100). */
  clave: 'enviada' | 'visto' | 'jefe' | 'rrhh' | 'hoja' | 'registro' | 'cancelado';
  titulo: string;
  quien: string | null;
  cuando: string | null;
  estado: 'hecho' | 'actual' | 'pendiente' | 'cortado';
  icono: string;
  detalle?: string;
}

/** Un escalón del recorrido horizontal (maqueta-permisos-detalle.html). */
interface Paso {
  titulo: string;
  /** Quién: el nombre, o todos los de RRHH mientras nadie lo resolvió. */
  quien: string;
  cuando: string;
  estado: Hito['estado'];
  /** La solicitud ya llegó al paso siguiente: la línea va en verde. */
  lineaOk: boolean;
  detalle?: string;
  titleAttr?: string;
}

/** Un día del mini calendario. */
interface DiaCal {
  dia: number;
  fuera: boolean;
  pedido: boolean;
  inicio: boolean;
  fin: boolean;
  otraAusencia: boolean;
}

/** GET /agenda/ausencias: permisos aprobados de mi gente (la capa del jefe en la agenda). */
interface AusenciaDto {
  meta: {
    permisoId: number;
    empleadoId: number;
    nombre: string;
    fotoUrl: string | null;
    area: string | null;
    tipoEtiqueta: string;
    desde: string;
    hasta: string;
  };
}

/** GET /vacaciones/previa: la misma cuenta que muestra el formulario al pedir. */
interface PreviaDto {
  aplica: boolean;
  diasHabiles?: number;
  /** Dias que descuenta la solicitud. */
  dias?: number;
  saldoActual?: number;
  saldoDespues?: number;
  periodo?: number;
  maxPeriodos?: number;
}

/**
 * Pagina del permiso (v2, maqueta-permisos-detalle.html): la solicitud, por
 * donde va y la conversacion de la cadena. Mismo flujo y misma API; los datos
 * de apoyo (dias habiles, saldo, quien mas falta) salen de endpoints que ya
 * existen y se ocultan si no se pueden calcular. Es el documento que RRHH
 * imprime como respaldo: la hoja impresa (.hoja-permiso) va sin controles ni
 * conversacion, con el recorrido y las firmas.
 */
@Component({
  selector: 'app-permiso-detalle',
  host: { '(window:beforeprint)': 'antesDeImprimir()' },
  imports: [
    DatePipe,
    RouterLink,
    FormsModule,
    CheckboxModule,
    ButtonModule,
    TextareaModule,
    DialogModule,
    SelectModule,
    MenuModule,
    CalendarioRango,
    Calificacion,
    Avatar,
  ],
  templateUrl: './permiso-detalle.html',
})
export class PermisoDetalle implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);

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
  /** Aprobar pide confirmación con el resumen de lo que se aprueba. */
  readonly confirmandoAprobacion = signal(false);
  /** Lo que RRHH elige al aprobar un permiso (ADR-063). */
  readonly calificacion = signal<string | null>(null);
  readonly motivoRechazo = signal('');

  // Correccion de RRHH
  readonly corrigiendo = signal(false);
  readonly nuevoTipo = signal<string>('');
  /** Las fechas en YYYY-MM-DD, como las da el calendario de rango. */
  readonly nuevoDesde = signal<string | null>(null);
  readonly nuevoHasta = signal<string | null>(null);
  /** Lo que dura (ADR-096): días, medio día con su mitad, o unas horas; 'medio' = medio día de antes, sin mitad. */
  readonly nuevaDuracion = signal<'dias' | 'manana' | 'tarde' | 'medio' | 'horas'>('dias');
  readonly nuevaHoraDesde = signal('');
  readonly nuevaHoraHasta = signal('');
  readonly razonCorreccion = signal('');

  // RR.HH. elimina la solicitud (2026-12-09)
  readonly eliminando = signal(false);
  readonly razonEliminar = signal('');

  /** Datos de apoyo; null = no se pudo calcular con la API actual y no se muestra. */
  readonly previa = signal<PreviaDto | null>(null);
  readonly ausencias = signal<AusenciaDto[]>([]);
  /** Mes que muestra el mini calendario (año, mes 0-11). */
  readonly mesCal = signal<{ a: number; m: number } | null>(null);

  /**
   * "← Permisos" vuelve a la pestaña de la que vino: la lista deja la pestaña
   * en su dirección (?pestana=). Se lee de la navegación que trajo hasta acá.
   */
  readonly volverParams: Params | null = volverDesde(this.router);

  readonly tipos = TIPOS_PERMISO;
  readonly campoLabel = CAMPO_LABEL;

  readonly tipoLabel = TIPO_LABEL;
  readonly estadoLabel = ESTADO_LABEL;
  /**
   * El estado de la hoja impresa. Se imprime para firmar cuando RR.HH. ya
   * confirmo (ADR-100): ese papel dice "Confirmado", es el documento final;
   * RR.HH. lo registra y lo archiva con las firmas. Antes es un borrador.
   */
  readonly estadoHoja = computed(() => {
    const p = this.permiso();
    if (!p) return '';
    if (this.esVistoBueno()) return 'Esperando el visto bueno';
    if (p.estado === 'aprobado_jefe') return p.confirmadoEn ? 'Confirmado' : 'Aprobado · por confirmar en RR.HH.';
    if (p.estado === 'aprobado') return 'Registrado';
    if (faseRrhh(p) === 'por_confirmar') return 'Por confirmar en RR.HH.';
    if (p.eliminacion) return 'Eliminada por RR.HH.';
    return ESTADO_LABEL[p.estado];
  });

  private readonly rol = computed(() => this.auth.rol());
  private readonly esGestor = computed(() => this.auth.tiene('permisos.gestionar'));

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

  /**
   * Puede resolver quien tiene la pelota en la etapa actual: quien da el visto
   * bueno, el jefe (o alguien arriba en su cadena) y, cuando el flujo termino,
   * RR.HH. para confirmarlo y registrarlo. RR.HH. no resuelve lo que sigue en
   * curso (ADR-099).
   */
  readonly puedeResolver = computed(() => {
    const p = this.permiso();
    if (!p || this.cerrado()) return false;
    if (this.esVistoBueno()) return !!p.puedoDarVistoBueno;
    if (this.esConfirmacion() || this.esRegistro()) return true;
    return p.puedoAprobarEtapa1 ?? (this.rol() === 'jefe_area' && p.estado === 'solicitado');
  });

  /** RR.HH. confirma lo que aprobó el jefe (ADR-100). */
  readonly esConfirmacion = computed(() => !!this.permiso()?.puedoConfirmar);
  /** El cierre de RR.HH.: registrar lo confirmado con la hoja firmada (ADR-099). */
  readonly esRegistro = computed(() => !!this.permiso()?.puedoRegistrar);
  /** Al registrar sin la hoja de la app: la de papel está firmada. */
  readonly hojaFirmada = signal(false);

  /** El botón de la barra y del diálogo. */
  readonly accionTexto = computed(() =>
    this.esVistoBueno() ? 'Dar visto bueno' : this.esConfirmacion() ? 'Confirmar' : this.esRegistro() ? 'Registrar' : 'Aprobar',
  );

  // ---------- La hoja firmada (ADR-100) ----------

  readonly subiendoHoja = signal(false);

  /** La caja "Hoja firmada": desde que el jefe aprueba; registrada, si llegó por la app. */
  readonly verCajaHoja = computed(() => {
    const p = this.permiso();
    return !!p && (p.estado === 'aprobado_jefe' || (p.estado === 'aprobado' && !!p.hojaFirmada));
  });

  /** La hoja que envió, para verla en otra pestaña (con ?v= por si la cambia). */
  readonly urlHoja = computed(() => {
    const p = this.permiso();
    return p?.hojaFirmada ? `/api/v1/permisos/${p.id}/hoja-firmada?v=${encodeURIComponent(p.hojaFirmada.subido)}` : null;
  });

  /** Quienes firman la hoja además del solicitante y RR.HH., según su flujo: el visto bueno y el jefe. */
  readonly firmantes = computed(() => {
    const otros = this.firmas()
      .filter((f) => f.rol !== 'Solicitante' && f.rol !== 'Recursos Humanos' && f.nombre)
      .map((f) => f.nombre);
    return otros.length > 1 ? `${otros.slice(0, -1).join(', ')} y ${otros.at(-1)}` : (otros[0] ?? '');
  });

  /** Qué dice la caja de la hoja según quién mira y en qué va. */
  readonly textoHoja = computed(() => {
    const p = this.permiso();
    if (!p) return '';
    const firman = this.firmantes() ? `, hazla firmar por ${this.firmantes()}` : '';
    // Al jefe y a quien dio el visto bueno no se les ofrece subirla ni registrarla
    // (no pueden): se les dice que también la firman.
    const yo = this.auth.usuario()?.email;
    const firmo = !!yo && (p.vistoBuenoPor?.email === yo || p.aprobadoJefePor?.email === yo);
    if (!p.confirmadoEn) {
      if (this.esMio()) return 'Cuando RR.HH. confirme tu solicitud, imprimes la hoja, la firmas y la envías desde aquí o desde la app.';
      return this.esGestor()
        ? `Al confirmarla, ${p.empleado.nombre} recibe el aviso para imprimir la hoja, hacerla firmar y enviarla.`
        : `Cuando RR.HH. la confirme, ${p.empleado.nombre} imprime la hoja, la hace firmar${firmo ? ' (también por ti)' : ''} y la envía.`;
    }
    if (this.esMio()) return `RR.HH. confirmó tu solicitud. Imprime la hoja, fírmala${firman} y envía una foto clara o un PDF.`;
    return this.esGestor()
      ? `Falta que ${p.empleado.nombre} envíe la hoja firmada. Si la trae en papel, puedes escanearla y subirla, o marcarla al registrar.`
      : `RR.HH. la confirmó: falta que ${p.empleado.nombre} envíe la hoja firmada${firmo ? '; tú también la firmas' : firman ? ` (la firman ${this.firmantes()})` : ''}.`;
  });

  /** Envía la hoja firmada: una foto (se achica para que pese poco) o un PDF. */
  async enviarHoja(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    const p = this.permiso();
    if (!archivo || !p) return;
    if (archivo.type === 'application/pdf' && archivo.size > 5 * 1024 * 1024) {
      this.toast.add({ severity: 'warn', summary: 'El PDF pesa mucho', detail: 'Puede pesar hasta 5 MB' });
      return;
    }
    this.subiendoHoja.set(true);
    try {
      const hoja = archivo.type === 'application/pdf' ? await enBase64(archivo) : await fotoDeHoja(archivo);
      await this.api.put(`/permisos/${p.id}/hoja-firmada`, { ...hoja, nombre: archivo.name });
      this.toast.add({ severity: 'success', summary: 'Hoja enviada', detail: this.esMio() ? 'RR.HH. ya la puede registrar' : 'Quedó con la solicitud' });
      await this.cargar();
    } catch (err) {
      const msg = err instanceof HttpErrorResponse ? err.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'No se pudo enviar', detail: msg ?? 'Prueba con otra foto o un PDF' });
    } finally {
      this.subiendoHoja.set(false);
    }
  }

  readonly puedeCancelar = computed(() => !this.cerrado() && this.esMio());

  /** Espera el visto bueno de quien coordina la sede (ADR-097): se da el visto bueno, no se aprueba. */
  readonly esVistoBueno = computed(() => {
    const p = this.permiso();
    return p?.estado === 'solicitado' && p.vistoBueno === 'pendiente';
  });

  /**
   * Solo RRHH corrige, y no tiene sentido corregir algo rechazado o cancelado.
   * Un permiso ya aprobado si se corrige: es justo cuando se descubre que el
   * dia iba a cuenta de vacacion y no con goce.
   */
  readonly puedeCorregir = computed(() => {
    const e = this.permiso()?.estado;
    return this.esGestor() && e !== undefined && e !== 'rechazado' && e !== 'cancelado';
  });

  /** RR.HH. elimina lo que no debía existir (ej: una vacación de antes del ingreso); lo cerrado ya no cuenta. */
  readonly puedeEliminar = computed(() => {
    const e = this.permiso()?.estado;
    return this.esGestor() && e !== undefined && e !== 'rechazado' && e !== 'cancelado';
  });

  /** Lo que se borra al eliminar: lo dice el diálogo antes de confirmar. */
  readonly eliminarTexto = computed(() => {
    const p = this.permiso();
    if (!p) return '';
    const vacacion = TIPOS_QUE_DESCUENTAN.includes(p.tipo) ? ' Los días vuelven a su saldo de vacaciones.' : '';
    const erp = p.estado === 'aprobado' ? ' Si ya está en el ERP, la licencia de allá se anula en unos minutos.' : '';
    return `Deja de contar en la asistencia de ${p.empleado.nombre}.${vacacion}${erp}`;
  });

  /** Si alguna correccion toco el tipo, cual era el original. */
  /** De que se trata, segun quien pidio (ADR-063). */
  readonly pistaTexto = computed(() => {
    const p = this.permiso()?.pista;
    return p ? ({ salud: 'salud', tramite: 'un trámite', familiar: 'algo familiar', personal: 'algo personal' } as Record<string, string>)[p] ?? p : null;
  });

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
    const rechazadoEnVisto = p.estado === 'rechazado' && p.etapaRechazo === 'visto_bueno';
    const rechazadoEnJefe = p.estado === 'rechazado' && p.etapaRechazo === 'jefe';
    const rechazadoEnRrhh = p.estado === 'rechazado' && p.etapaRechazo === 'rrhh';
    const pasoJefe = p.estado === 'aprobado_jefe' || p.estado === 'aprobado';
    // Mientras espera el visto bueno (o si no lo dieron), el jefe y RRHH no llegan a verla.
    const antesDelJefe = this.esVistoBueno() || rechazadoEnVisto;

    const hitos: Hito[] = [
      {
        clave: 'enviada',
        titulo: 'Solicitud enviada',
        quien: this.nombre(p.solicitadoPor),
        cuando: p.creado,
        estado: 'hecho',
        icono: 'pi-send',
      },
    ];

    if (p.estado === 'cancelado') {
      const el = p.eliminacion;
      hitos.push({
        clave: 'cancelado',
        titulo: el ? 'Eliminada por RR.HH.' : 'Cancelado por el solicitante',
        quien: el ? (el.por ? this.nombre(el.por) : null) : this.nombre(p.solicitadoPor),
        cuando: el?.cuando ?? null,
        estado: 'cortado',
        icono: el ? 'pi-trash' : 'pi-ban',
        detalle: el?.razon || undefined,
      });
      return hitos;
    }

    // Visto bueno de quien coordina la sede, antes del jefe (ADR-097).
    const vb = p.cadena.vistoBueno;
    if (vb || rechazadoEnVisto) {
      hitos.push({
        clave: 'visto',
        titulo: `Visto bueno · ${vb?.etapa ?? p.vistoBuenoVia ?? 'la sede'}`,
        quien: p.vistoBuenoPor ? this.nombre(p.vistoBuenoPor) : (vb?.personas ?? []).map((x) => this.nombre(x)).join(' · '),
        cuando: p.vistoBuenoEn ?? null,
        estado: rechazadoEnVisto ? 'cortado' : this.esVistoBueno() ? 'actual' : 'hecho',
        icono: rechazadoEnVisto ? 'pi-times' : 'pi-thumbs-up',
        detalle: rechazadoEnVisto ? (p.rechazoMotivo ?? undefined) : undefined,
      });
    }

    if (sinJefe) {
      hitos.push({
        clave: 'jefe',
        titulo: p.cadena.etapa ?? (p.cadena.apruebaVia ? `Jefe de ${p.cadena.apruebaVia.nombre}` : 'Jefe de área'),
        quien: null,
        cuando: null,
        estado: 'hecho',
        icono: 'pi-forward',
        detalle: 'Nadie arriba con usuario para aprobar: pasa directo a RR.HH.',
      });
    } else {
      hitos.push({
        clave: 'jefe',
        // Si lo resolvió alguien de más arriba en la cadena, la etapa lleva su cargo (también en la hoja).
        titulo: p.aprobadoJefeCargo ?? p.cadena.etapa ?? (p.cadena.apruebaVia ? `Jefe de ${p.cadena.apruebaVia.nombre}` : 'Jefe de área'),
        quien: p.aprobadoJefePor
          ? this.nombre(p.aprobadoJefePor)
          : p.cadena.jefes.map((j) => this.nombre(j)).join(' · '),
        cuando: p.aprobadoJefeEn,
        estado: rechazadoEnJefe
          ? 'cortado'
          : pasoJefe
            ? 'hecho'
            : p.estado === 'solicitado' && !antesDelJefe
              ? 'actual'
              : 'pendiente',
        icono: rechazadoEnJefe ? 'pi-times' : 'pi-user-edit',
        // Aprobado por el jefe ya vale en la asistencia (ADR-099).
        detalle: rechazadoEnJefe ? (p.rechazoMotivo ?? undefined) : pasoJefe ? 'Desde aquí vale en la asistencia' : undefined,
      });
    }

    // Registrado antes de que RR.HH. confirmara (ADR-100): un solo paso de RR.HH.
    if (p.estado === 'aprobado' && !p.confirmadoEn) {
      hitos.push({
        clave: 'registro',
        titulo: 'Registro de RR.HH.',
        quien: p.aprobadoRrhhPor ? this.nombre(p.aprobadoRrhhPor) : null,
        cuando: p.aprobadoRrhhEn,
        estado: 'hecho',
        icono: 'pi-check-circle',
      });
      return hitos;
    }

    // RR.HH. confirma, el solicitante envia la hoja firmada y RR.HH. la registra (ADR-100).
    const confirmado = !!p.confirmadoEn;
    const rechazadoAlConfirmar = rechazadoEnRrhh && !confirmado;
    const rechazadoAlRegistrar = rechazadoEnRrhh && confirmado;
    const deRrhh = p.cadena.rrhh.map((r) => this.nombre(r)).join(' · ');
    hitos.push({
      clave: 'rrhh',
      titulo: 'Confirmación de RR.HH.',
      quien: p.confirmadoPor
        ? this.nombre(p.confirmadoPor)
        : rechazadoAlConfirmar && p.aprobadoRrhhPor
          ? this.nombre(p.aprobadoRrhhPor)
          : deRrhh,
      cuando: p.confirmadoEn ?? (rechazadoAlConfirmar ? p.aprobadoRrhhEn : null),
      estado: rechazadoAlConfirmar
        ? 'cortado'
        : confirmado
          ? 'hecho'
          : rechazadoEnJefe || antesDelJefe
            ? 'pendiente'
            : pasoJefe || sinJefe
              ? 'actual'
              : 'pendiente',
      icono: rechazadoAlConfirmar ? 'pi-times' : 'pi-verified',
      detalle: rechazadoAlConfirmar ? (p.rechazoMotivo ?? undefined) : undefined,
    });
    if (p.estado === 'rechazado' && !rechazadoAlRegistrar) return hitos;

    const hoja = p.hojaFirmada ?? null;
    hitos.push({
      clave: 'hoja',
      titulo: 'Hoja firmada',
      quien: this.nombre(hoja ? hoja.subidoPor : p.solicitadoPor),
      cuando: hoja?.subido ?? null,
      estado: hoja || p.estado === 'aprobado' ? 'hecho' : confirmado && p.estado === 'aprobado_jefe' ? 'actual' : 'pendiente',
      icono: 'pi-pen-to-square',
      // Registrada sin la hoja de la app: RR.HH. la tenia en papel.
      detalle: !hoja && p.estado === 'aprobado' ? 'En papel' : undefined,
    });
    hitos.push({
      clave: 'registro',
      titulo: 'Registro de RR.HH.',
      quien: p.aprobadoRrhhPor ? this.nombre(p.aprobadoRrhhPor) : deRrhh,
      cuando: p.aprobadoRrhhEn,
      estado: rechazadoAlRegistrar ? 'cortado' : p.estado === 'aprobado' ? 'hecho' : hoja && p.estado === 'aprobado_jefe' ? 'actual' : 'pendiente',
      icono: rechazadoAlRegistrar ? 'pi-times' : 'pi-check-circle',
      detalle: rechazadoAlRegistrar ? (p.rechazoMotivo ?? undefined) : undefined,
    });
    return hitos;
  });

  /** Vacación · 13 días: ícono, color y nombre del tipo. */
  readonly tipoVista = computed(() => estiloTipo(this.permiso()?.tipo ?? 'otro'));

  readonly pendiente = computed(() => {
    const e = this.permiso()?.estado;
    return e === 'solicitado' || e === 'aprobado_jefe';
  });

  /** "Esperando tu aprobación" si le toca al que mira; si no, en qué etapa está. */
  readonly pill = computed(() => {
    const p = this.permiso();
    if (!p) return null;
    const tieneJefe = p.cadena.jefes.length > 0 || !!p.aprobadoJefePor;
    const e = pillEstado(p.estado, tieneJefe, this.puedeResolver(), p.vistoBueno ?? null, faseRrhh(p));
    return p.eliminacion ? { ...e, texto: 'Eliminada' } : e;
  });

  /** Las vacaciones se cuentan en dias habiles, como el kardex (ADR-060); lo demas, en dias corridos. */
  readonly habiles = computed(() => {
    const h = this.permiso()?.diasHabiles;
    return h === undefined || h === null ? null : h;
  });
  readonly duracionTexto = computed(() => {
    const p = this.permiso();
    // Un permiso por horas se cuenta en horas (ADR-096).
    if (p?.horaDesde) return p.minutos ? textoHoras(p.minutos) : `de ${p.horaDesde} a ${p.horaHasta}`;
    const h = this.habiles();
    if (h === 0.5 || (h === null && this.dias() === 0.5)) return textoDuracion(p ?? { medioDia: true });
    return h === null ? duracion(this.dias()) : `${duracion(h)} ${h === 1 ? 'hábil' : 'hábiles'}`;
  });

  /** La etiqueta del día de un permiso de un solo día: "De 16:00 a 18:30", "Medio día por la tarde" o "El día". */
  readonly etiquetaDia = computed(() => {
    const p = this.permiso();
    const t = p ? textoDuracion(p) : '';
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'El día';
  });

  /**
   * Las opciones de lo que dura, al corregir. Las vacaciones van por días
   * completos (2026-11-18): una de medio día de antes conserva solo la suya.
   */
  readonly duraciones = computed(() => {
    const p = this.permiso();
    const vacacion = this.nuevoTipo() === 'vacacion' || this.nuevoTipo() === 'a_cuenta_vacacion';
    const medios = [
      { value: 'manana', label: 'Medio día por la mañana' },
      { value: 'tarde', label: 'Medio día por la tarde' },
      ...(p?.medioDia && !p?.mitad ? [{ value: 'medio', label: 'Medio día (sin decir cuál)' }] : []),
    ];
    if (vacacion) {
      const suya = p?.medioDia && p.tipo === this.nuevoTipo() ? medios.filter((m) => m.value === (p.mitad ?? 'medio')) : [];
      return [{ value: 'dias', label: 'Días completos' }, ...suya];
    }
    return [{ value: 'dias', label: 'Días completos' }, ...medios, { value: 'horas', label: 'Unas horas' }];
  });

  /** El recorrido de siempre (hitos), en horizontal y con palabras de la maqueta. */
  readonly recorrido = computed<Paso[]>(() => {
    const p = this.permiso();
    const hitos = this.hitos();
    if (!p) return [];
    const eliminada = !!p.eliminacion;
    return hitos.map((h, i) => {
      const esperandoDesde =
        h.clave === 'rrhh'
          ? (p.aprobadoJefeEn ?? p.vistoBuenoEn ?? p.creado)
          : h.clave === 'hoja'
            ? (p.confirmadoEn ?? p.creado)
            : h.clave === 'registro'
              ? (p.hojaFirmada?.subido ?? p.confirmadoEn ?? p.creado)
              : p.creado;
      let cuando = '—';
      if (h.estado === 'actual') cuando = `Esperando · ${haceCuanto(esperandoDesde)}`;
      else if (h.estado === 'cortado' && h.clave === 'cancelado' && eliminada) cuando = h.cuando ? diaMesHora(h.cuando) : 'Eliminada';
      else if (h.estado === 'cortado') cuando = h.clave === 'cancelado' ? 'Cancelada' : 'Rechazada';
      else if (h.estado === 'pendiente') cuando = 'Pendiente';
      else if (h.cuando) cuando = diaMesHora(h.cuando);
      else if (h.clave === 'jefe') cuando = 'Directo a RR.HH.';
      else if (h.clave === 'hoja' && h.detalle) cuando = h.detalle;
      const titulos: Record<Hito['clave'], string> = {
        enviada: 'Enviada',
        visto: 'Visto bueno',
        jefe: 'Jefe de área',
        rrhh: 'Confirmación',
        hoja: 'Hoja firmada',
        registro: 'Registro',
        cancelado: eliminada ? 'Eliminada' : 'Cancelada',
      };
      return {
        titulo: titulos[h.clave],
        quien: h.clave === 'jefe' && !h.quien ? 'Sin jefe con usuario' : nombrePropio(h.quien ?? ''),
        cuando,
        estado: h.estado,
        // Verde hasta donde llegó la solicitud (como la maqueta): del paso hecho al que sigue
        lineaOk: h.estado === 'hecho' && (hitos[i + 1]?.estado === 'hecho' || hitos[i + 1]?.estado === 'actual'),
        detalle: h.estado === 'cortado' ? h.detalle : undefined,
        // El cargo real de la etapa 1 ("Jefe de Administración y Finanzas") queda a mano.
        titleAttr: h.clave === 'jefe' ? h.titulo : undefined,
      };
    });
  });

  /** Días hábiles "10 de 13": solo si la API lo calcula para esta persona (ver cargarApoyo). */
  readonly habilesTexto = computed(() => {
    const v = this.previa();
    if (!v?.aplica || v.diasHabiles === undefined) return null;
    return `${diasTexto(v.diasHabiles)} de ${diasTexto(this.dias())}`;
  });

  /** Saldo antes → después: solo mientras está pendiente (aprobada, el saldo ya la descontó). */
  readonly saldoTexto = computed(() => {
    const v = this.previa();
    if (!this.pendiente() || !v?.aplica || v.saldoActual === undefined || v.saldoDespues === undefined) return null;
    return { antes: diasTexto(v.saldoActual), despues: diasTexto(v.saldoDespues) };
  });

  /**
   * Lo que RR.HH. autoriza al confirmar una vacación, con el flujo de siempre
   * (ADR-106): los días que serían prestados o anticipo y un período de más.
   */
  readonly autoriza = computed(() => {
    const v = this.previa();
    if (!this.pendiente() || !v?.aplica) return [];
    const lineas: string[] = [];
    if (v.saldoDespues !== undefined && v.saldoDespues < 0 && v.dias !== undefined) {
      const n = Math.min(v.dias, -v.saldoDespues);
      lineas.push(`Usa ${diasTexto(n)} ${n === 1 ? 'día prestado' : 'días prestados'} o anticipo: se descuentan al activarse su siguiente gestión.`);
    }
    if (v.periodo !== undefined && v.maxPeriodos !== undefined && v.periodo > v.maxPeriodos) {
      lineas.push(`Es el período ${v.periodo} de la gestión: la ley permite ${v.maxPeriodos}.`);
    }
    return lineas;
  });
  readonly autorizaQuien = computed(() => {
    if (this.esConfirmacion()) return 'Lo autorizas al confirmarla.';
    return this.permiso()?.confirmadoEn ? 'RR.HH. ya lo confirmó.' : 'Lo autoriza RR.HH. al confirmarla.';
  });

  /** Quien más de su área falta en esas fechas (permisos aprobados), sin contarla a ella. */
  readonly tambienFuera = computed(() => {
    const p = this.permiso();
    if (!p) return [];
    const area = p.cadena.area?.nombre ?? null;
    return this.ausencias()
      .map((a) => a.meta)
      .filter((m) => m.empleadoId !== p.empleado.id && (!area || m.area === area));
  });

  readonly nombresFuera = computed(() => this.tambienFuera().map((o) => o.nombre).join(', '));

  /** El mini calendario del mes: los días pedidos y un punto donde falta alguien más del equipo. */
  readonly calendario = computed(() => {
    const p = this.permiso();
    const mc = this.mesCal();
    if (!p || !mc) return null;
    const desde = p.fechaDesde.slice(0, 10);
    const hasta = p.fechaHasta.slice(0, 10);
    const otros = this.tambienFuera();
    const iso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const primero = new Date(mc.a, mc.m, 1);
    // Semanas de lunes a domingo, como la maqueta
    const inicio = new Date(mc.a, mc.m, 1 - ((primero.getDay() + 6) % 7));
    const ultimo = new Date(mc.a, mc.m + 1, 0);
    const fin = new Date(mc.a, mc.m, ultimo.getDate() + ((7 - ultimo.getDay()) % 7));
    const diasCal: DiaCal[] = [];
    for (const d = new Date(inicio); d <= fin; d.setDate(d.getDate() + 1)) {
      const f = iso(d);
      const fuera = d.getMonth() !== mc.m;
      const pedido = !fuera && f >= desde && f <= hasta;
      diasCal.push({
        dia: d.getDate(),
        fuera,
        pedido,
        inicio: pedido && f === desde,
        fin: pedido && f === hasta,
        otraAusencia: !fuera && otros.some((o) => f >= o.desde && f <= o.hasta),
      });
    }
    const [a0, m0] = [Number(desde.slice(0, 4)), Number(desde.slice(5, 7)) - 1];
    const [a1, m1] = [Number(hasta.slice(0, 4)), Number(hasta.slice(5, 7)) - 1];
    const n = mc.a * 12 + mc.m;
    return {
      titulo: mesLargo(mc.a, mc.m),
      dias: diasCal,
      // Flechas solo si el permiso cruza de mes
      anterior: n > a0 * 12 + m0,
      siguiente: n < a1 * 12 + m1,
    };
  });

  /**
   * Qué pasa después (ADR-099, ADR-100): el jefe aprueba y desde ahí vale;
   * RR.HH. confirma y el solicitante imprime la hoja, la hace firmar y la
   * envía; RR.HH. la registra y ahí termina. Mismo criterio que la API.
   */
  readonly siguientePaso = computed(() => {
    const p = this.permiso();
    if (!p) return '';
    if (this.esVistoBueno()) {
      return p.cadena.jefes.length > 0
        ? 'Con tu visto bueno pasa a su jefe para que lo apruebe.'
        : 'Con tu visto bueno pasa a RR.HH., que lo confirma.';
    }
    if (this.esConfirmacion()) {
      const firma = 'imprime la hoja, la hace firmar y la envía desde la app';
      return p.estado === 'aprobado_jefe'
        ? `Su jefe ya la aprobó. Al confirmarla, ${p.empleado.nombre} ${firma}.`
        : `No tiene jefe que la apruebe: al confirmarla queda aprobada y vale. Después ${p.empleado.nombre} ${firma}.`;
    }
    if (!this.esRegistro()) return 'Queda aprobada y desde ahora vale en la asistencia. Después RR.HH. la confirma y se firma la hoja.';
    const vacacion = TIPOS_QUE_DESCUENTAN.includes(p.tipo) ? ' Se descuenta del saldo de vacaciones.' : '';
    return `Al registrarla termina el flujo: va al ERP y a la planilla.${vacacion}`;
  });

  /** Corregir, Eliminar y Cancelar van en el menú ⋯. */
  readonly masAcciones = computed<MenuItem[]>(() => {
    const items: MenuItem[] = [];
    if (this.puedeCorregir()) {
      items.push({ label: 'Corregir', icon: 'pi pi-pencil', command: () => this.abrirCorreccion() });
    }
    if (this.puedeEliminar()) {
      items.push({ label: 'Eliminar', icon: 'pi pi-trash', command: () => this.abrirEliminar() });
    }
    if (this.puedeCancelar()) {
      items.push({ label: 'Cancelar solicitud', icon: 'pi pi-ban', command: () => void this.cancelar() });
    }
    return items;
  });

  // ---------- Hoja impresa (impresion-permiso.pdf) ----------

  /** "Página: 1 de N": se cuenta justo antes de imprimir (antesDeImprimir). */
  readonly paginas = signal(1);
  readonly diaLargo = diaLargo;
  readonly nombreTipo = computed(() => {
    const t = this.permiso()?.tipo ?? '';
    return NOMBRE_TIPO[t] ?? this.tipoLabel[t] ?? t;
  });
  readonly duracionImpresa = computed(() => {
    const p = this.permiso();
    // Por horas (ADR-096): las de su horario que cubre, en letras.
    if (p?.horaDesde) return p.minutos ? `${horasFormal(p.minutos)} (de ${p.horaDesde} a ${p.horaHasta})` : `De ${p.horaDesde} a ${p.horaHasta}`;
    const h = this.habiles();
    const base = h === null ? duracionFormal(this.dias()) : `${duracionFormal(h)} ${h === 1 ? 'hábil' : 'hábiles'}`;
    return p?.medioDia && p.mitad ? `${base} (${p.mitad === 'manana' ? 'por la mañana' : 'por la tarde'})` : base;
  });

  /**
   * El saldo en la hoja. Pendiente: el antes y el después exactos de la previa.
   * Aprobada: el saldo al imprimir y lo que descontó (el saldo del momento de
   * la aprobación no se guarda). Sin datos para quien imprime: una raya.
   */
  readonly saldoImpreso = computed(() => {
    const p = this.permiso();
    if (!p) return '';
    if (!TIPOS_QUE_DESCUENTAN.includes(p.tipo)) return 'No descuenta vacaciones';
    if (p.estado === 'rechazado' || p.estado === 'cancelado') return 'No descontó';
    const v = this.previa();
    if (!v?.aplica || v.saldoActual === undefined) return '—';
    if (this.pendiente() && v.saldoDespues !== undefined) {
      return `Anterior: ${diasTexto(v.saldoActual)} · Posterior: ${diasTexto(v.saldoDespues)} días`;
    }
    const habiles = v.diasHabiles ?? 0;
    const desconto = p.medioDia && habiles <= 1 ? 0.5 : habiles;
    return `Al imprimir: ${diasTexto(v.saldoActual)} días (descontó ${diasTexto(desconto)})`;
  });

  /**
   * El cuadro de trámite: los hitos de siempre, en lenguaje de documento. La
   * hoja se imprime para firmar cuando RR.HH. ya confirmó (ADR-100): no lleva
   * filas pendientes de la hoja ni del registro, que es lo que se hace con
   * ese mismo papel. Si se reimprime registrada, el registro sale al final.
   */
  readonly cuadro = computed(() =>
    this.hitos()
      .filter((h) => h.clave !== 'hoja' && !(h.clave === 'registro' && h.estado !== 'hecho' && h.estado !== 'cortado'))
      .map((h, i) => {
        const directo = h.clave === 'jefe' && !h.quien;
        const etapas: Record<Hito['clave'], string> = {
          enviada: 'Solicitud enviada',
          visto: h.titulo,
          jefe: h.titulo,
          rrhh: 'Recursos Humanos (confirmación)',
          hoja: 'Hoja firmada',
          registro: 'Recursos Humanos (registro y archivo)',
          cancelado: h.titulo,
        };
        let resultado = 'Pendiente';
        if (h.clave === 'enviada') resultado = 'Enviada';
        else if (directo) resultado = 'Directo a RR.HH.';
        else if (h.estado === 'cortado') resultado = h.clave === 'cancelado' ? (this.permiso()?.eliminacion ? 'Eliminado' : 'Cancelado') : 'Rechazado';
        else if (h.estado === 'hecho') resultado = h.clave === 'registro' ? 'Registrado' : h.clave === 'rrhh' ? 'Confirmado' : 'Conforme';
        else if (h.estado === 'actual') resultado = h.clave === 'rrhh' ? 'Por confirmar' : 'En revisión';
        return {
          n: i + 1,
          etapa: etapas[h.clave],
          responsable: h.quien ? nombrePropio(h.quien) : '—',
          cuando: h.cuando && !directo ? fechaHora(h.cuando) : '—',
          resultado,
          fuerte: (h.clave === 'registro' || h.clave === 'rrhh') && h.estado === 'hecho',
        };
      }),
  );

  readonly diaCorto = diaCorto;
  readonly diasDeAnticipacion = diasDeAnticipacion;
  readonly cuandoPermiso = cuandoPermiso;
  readonly rangoFechas = rangoFechas;
  readonly diaMesHora = diaMesHora;
  readonly fotoDe = fotoDe;
  readonly nombreSucursal = nombreSucursal;
  readonly diasCorridos = diasCorridos;
  readonly duracion = duracion;

  async ngOnInit(): Promise<void> {
    await this.cargar();
    const p = this.permiso();
    if (!p) return;
    this.mesCal.set({ a: Number(p.fechaDesde.slice(0, 4)), m: Number(p.fechaDesde.slice(5, 7)) - 1 });
    const apoyo = this.cargarApoyo(p);
    // El 🖨 de la lista (y "Imprimir la hoja" de la app) llega con ?imprimir=1: la
    // misma hoja que el botón Imprimir, ya con el saldo y los días hábiles.
    if (this.route.snapshot.queryParamMap.get('imprimir')) {
      await this.router.navigate([], { relativeTo: this.route, queryParams: { imprimir: null }, replaceUrl: true });
      await apoyo;
      setTimeout(() => this.imprimir(), 300);
    }
  }

  /**
   * Días hábiles, saldo y quién más falta. Todo con la API de siempre:
   * - /vacaciones/previa calcula para otra persona solo si el que mira gestiona
   *   vacaciones (RRHH); a un jefe le devolvería su propio saldo, así que no se pide.
   * - /agenda/ausencias trae los permisos aprobados de la gente del que mira.
   */
  private async cargarApoyo(p: PermisoDetalleDto): Promise<void> {
    const mio = this.esMio();
    const gestorVacaciones = this.auth.tiene('vacaciones.gestionar');
    const desde = p.fechaDesde.slice(0, 10);
    const hasta = p.fechaHasta.slice(0, 10);
    const [previa, ausencias] = await Promise.all([
      TIPOS_QUE_DESCUENTAN.includes(p.tipo) && (mio || gestorVacaciones)
        ? this.api
            .get<PreviaDto>('/vacaciones/previa', {
              tipo: p.tipo,
              desde,
              hasta,
              medioDia: p.medioDia ? '1' : '',
              // Esta misma solicitud ya cuenta "en tramite": sin esto se descontaba dos veces (0 → -8 por 4 dias).
              excluirId: String(p.id),
              ...(mio ? {} : { empleadoId: p.empleado.id }),
            })
            .catch(() => null)
        : Promise.resolve(null),
      this.api.get<AusenciaDto[]>('/agenda/ausencias', { desde, hasta }).catch(() => []),
    ]);
    this.previa.set(previa);
    this.ausencias.set(ausencias);
  }

  moverMes(delta: number): void {
    this.mesCal.update((m) => {
      if (!m) return m;
      const d = new Date(m.a, m.m + delta, 1);
      return { a: d.getFullYear(), m: d.getMonth() };
    });
  }

  /** Enter manda; Shift+Enter hace un salto de línea. */
  teclaMensaje(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void this.enviarMensaje();
    }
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

  /** Marca el mensaje propio para distinguirlo en el hilo. */
  esPropio(m: MensajeDto): boolean {
    return m.usuario.email === this.auth.usuario()?.email;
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

  /** RR.HH. califica un permiso (no una vacacion) al confirmarlo (ADR-063, ADR-100). */
  readonly califica = computed(() => {
    const p = this.permiso();
    return !!p && this.esConfirmacion() && p.tipo !== 'vacacion' && esAprobacionFinal(p);
  });

  /** Un permiso sin calificar no se confirma sin elegir; no se registra sin la hoja firmada (de la app o en papel). */
  readonly faltaCalificar = computed(
    () =>
      (this.califica() && this.permiso()?.tipo === 'permiso' && !this.calificacion()) ||
      (this.esRegistro() && !this.permiso()?.hojaFirmada && !this.hojaFirmada()),
  );

  abrirAprobacion(): void {
    const t = this.permiso()?.tipo ?? '';
    this.calificacion.set(['permiso_goce', 'permiso_sin_goce', 'licencia_medica', 'a_cuenta_vacacion', 'compensacion', 'otro'].includes(t) ? t : null);
    this.hojaFirmada.set(false);
    this.confirmandoAprobacion.set(true);
  }

  async aprobar(): Promise<void> {
    if (this.esVistoBueno()) {
      await this.accion('visto-bueno', {}, 'Visto bueno dado');
      return;
    }
    if (this.faltaCalificar()) return;
    if (this.esConfirmacion()) {
      const c = this.califica() ? this.calificacion() : null;
      await this.accion('confirmar', c ? { calificacion: c } : {}, 'Permiso confirmado');
      return;
    }
    if (this.esRegistro()) {
      await this.accion('registrar', { hojaFirmada: this.hojaFirmada() }, 'Permiso registrado');
      return;
    }
    await this.accion('aprobar', {}, 'Permiso aprobado');
  }

  async confirmarAprobacion(): Promise<void> {
    await this.aprobar();
    this.confirmandoAprobacion.set(false);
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
    this.nuevoDesde.set(p.fechaDesde.slice(0, 10));
    this.nuevoHasta.set(p.fechaHasta.slice(0, 10));
    this.nuevaDuracion.set(p.horaDesde ? 'horas' : p.medioDia ? ((p.mitad as 'manana' | 'tarde' | null) ?? 'medio') : 'dias');
    this.nuevaHoraDesde.set(p.horaDesde ?? '');
    this.nuevaHoraHasta.set(p.horaHasta ?? '');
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
    // Un solo día elegido: el calendario deja "hasta" vacío.
    const hasta = this.nuevoHasta() ?? desde;
    if (!desde) {
      this.toast.add({ severity: 'warn', summary: 'Faltan las fechas', detail: 'Elige los días en el calendario' });
      return;
    }
    if (desde !== p.fechaDesde.slice(0, 10)) cambios['fechaDesde'] = desde;
    if (hasta && hasta !== p.fechaHasta.slice(0, 10)) cambios['fechaHasta'] = hasta;
    // Lo que dura (ADR-096): si cambia, va entero; la API recalcula los minutos.
    const d = this.nuevaDuracion();
    const antes = p.horaDesde ? 'horas' : p.medioDia ? (p.mitad ?? 'medio') : 'dias';
    const horasCambian = d === 'horas' && (this.nuevaHoraDesde() !== p.horaDesde || this.nuevaHoraHasta() !== p.horaHasta);
    if (d !== antes || horasCambian) {
      if (d === 'horas' && (!this.nuevaHoraDesde() || !this.nuevaHoraHasta())) {
        this.toast.add({ severity: 'warn', summary: 'Falta la hora', detail: 'Escribe a qué hora sale y a qué hora vuelve' });
        return;
      }
      cambios['medioDia'] = d === 'manana' || d === 'tarde' || d === 'medio';
      cambios['mitad'] = d === 'manana' || d === 'tarde' ? d : null;
      cambios['horaDesde'] = d === 'horas' ? this.nuevaHoraDesde() : null;
      cambios['horaHasta'] = d === 'horas' ? this.nuevaHoraHasta() : null;
    }

    if (Object.keys(cambios).length === 1) {
      this.toast.add({ severity: 'warn', summary: 'No cambiaste nada' });
      return;
    }
    await this.accion('corregir', cambios, 'Correccion guardada');
    this.corrigiendo.set(false);
    // Con otras fechas o tipo, los días hábiles, el saldo y el calendario se vuelven a calcular.
    const q = this.permiso();
    if (!q) return;
    this.mesCal.set({ a: Number(q.fechaDesde.slice(0, 4)), m: Number(q.fechaDesde.slice(5, 7)) - 1 });
    await this.cargarApoyo(q);
  }

  /** Las fechas nuevas, del calendario de rango. */
  elegirFechas(r: { desde: string | null; hasta: string | null }): void {
    this.nuevoDesde.set(r.desde);
    this.nuevoHasta.set(r.hasta);
  }

  abrirEliminar(): void {
    this.razonEliminar.set('');
    this.eliminando.set(true);
  }

  async confirmarEliminar(): Promise<void> {
    const razon = this.razonEliminar().trim();
    if (razon.length < 3) return;
    await this.accion('eliminar', { razon }, 'Solicitud eliminada');
    this.eliminando.set(false);
  }

  /** Como mostrar el antes/despues de cada campo corregido. */
  valor(campo: string, v: unknown): string {
    if (v === null || v === undefined || v === '') return '—';
    if (campo === 'tipo') return TIPO_LABEL[String(v)] ?? String(v);
    if (campo === 'medioDia') return v ? 'Sí' : 'No';
    if (campo === 'mitad') return v === 'manana' ? 'Por la mañana' : v === 'tarde' ? 'Por la tarde' : String(v);
    if (campo === 'minutos') return textoHoras(Number(v));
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

  /**
   * Los casilleros de firma de la hoja. Si una etapa ya se resolvio va el
   * nombre y la fecha impresos; si no, queda el casillero en blanco para
   * firmar a mano.
   */
  firmas(): { rol: string; nombre: string; fecha: string }[] {
    const p = this.permiso();
    if (!p) return [];
    const f = (d: string | null): string => `Fecha: ${d ? fechaCorta(d) : '____ / ____ / ________'}`;
    const casilleros = [
      { rol: 'Solicitante', nombre: p.empleado.nombre, fecha: f(p.creado) },
    ];
    // El visto bueno de la sede va antes del jefe, si el cargo lo pide (ADR-097).
    if (p.cadena.vistoBueno || p.vistoBuenoPor) {
      casilleros.push({
        rol: `Vo. Bo. ${p.cadena.vistoBueno?.etapa ?? p.vistoBuenoVia ?? ''}`.trim(),
        nombre: nombrePropio(
          p.vistoBuenoPor
            ? this.nombre(p.vistoBuenoPor)
            : (p.cadena.vistoBueno?.personas ?? []).map((x) => this.nombre(x)).join(' / '),
        ),
        fecha: f(p.vistoBuenoEn ?? null),
      });
    }
    // Sin jefe de area esa firma no existe: no se imprime un casillero vacio
    // que nadie va a firmar.
    if (p.cadena.jefes.length > 0 || p.aprobadoJefePor) {
      casilleros.push({
        // "Jefe de Administración y Finanzas" -> "Jefe de Adm. y Finanzas", como el formato de RRHH.
        // Si aprobó alguien de más arriba en la cadena, firma con su cargo.
        rol: (p.aprobadoJefeCargo ?? p.cadena.etapa ?? 'Jefe de área').replace(/Administraci[oó]n/g, 'Adm.'),
        nombre: nombrePropio(
          p.aprobadoJefePor
            ? this.nombre(p.aprobadoJefePor)
            : p.cadena.jefes.map((j) => this.nombre(j)).join(' / '),
        ),
        fecha: f(p.aprobadoJefeEn),
      });
    }
    // RR.HH. firma tambien (ADR-100): quien confirmo, con la fecha de la confirmacion.
    const rrhh = p.confirmadoPor ?? p.aprobadoRrhhPor;
    casilleros.push({
      rol: 'Recursos Humanos',
      nombre: nombrePropio(rrhh ? this.nombre(rrhh) : p.cadena.rrhh.map((r) => this.nombre(r)).join(' / ')),
      fecha: f(p.confirmadoEn ?? p.aprobadoRrhhEn),
    });
    return casilleros;
  }

  imprimir(): void {
    window.print();
  }

  /**
   * Antes de imprimir (el botón o Ctrl+P) se cuentan las hojas para
   * "Página: 1 de N": se mide una copia de la hoja al ancho útil de A4 (el
   * más angosto) contra el alto útil de carta (el más bajo).
   */
  antesDeImprimir(): void {
    const hoja = document.querySelector<HTMLElement>('.hoja-permiso');
    if (!hoja) return;
    const copia = hoja.cloneNode(true) as HTMLElement;
    copia.classList.add('hoja-medir');
    document.body.appendChild(copia);
    const alto = copia.getBoundingClientRect().height;
    copia.remove();
    const altoUtil = ((279 - 2 * 14) * 96) / 25.4;
    this.paginas.set(Math.max(1, Math.ceil((alto - 2) / altoUtil)));
    // La impresión arma las hojas enseguida: el número tiene que estar ya en la página.
    this.cdr.detectChanges();
  }
}

/** "MONICA RUIZ · Victor Manuel" -> "Monica Ruiz · Victor Manuel": solo los nombres guardados en mayúsculas. */
function nombrePropio(texto: string): string {
  return texto.replace(/[^·/]+/g, (n) =>
    n === n.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{2}/.test(n)
      ? n.toLowerCase().replace(/(^|\s)(\S)/g, (_, esp: string, l: string) => esp + l.toUpperCase())
      : n,
  );
}

/** Si se llegó desde la lista con una pestaña elegida, "← Permisos" vuelve a ella. */
function volverDesde(router: Router): Params | null {
  const previa = router.currentNavigation()?.previousNavigation?.finalUrl;
  const segmentos = previa?.root.children['primary']?.segments.map((x) => x.path) ?? [];
  if (!previa || segmentos.length !== 1 || segmentos[0] !== 'permisos') return null;
  const pestana = previa.queryParams['pestana'];
  return typeof pestana === 'string' ? { pestana } : null;
}

/** "26/09/2026 12:21" (un momento, en hora local) */
function fechaHora(iso: string): string {
  const d = new Date(iso);
  return `${fechaCorta(iso)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function fechaCorta(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

