import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { BellIcon, KeyIcon, LucideAngularModule } from 'lucide-angular';
import { Icono } from '../icono';
import type { NombreIcono } from '../iconos';
import { MessageService, type ToastMessageOptions } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { PopoverModule } from 'primeng/popover';
import { ROL_LABEL, type PermisoClave } from '@asistencia/shared';
import { AuthService } from '../auth.service';
import { ApiService } from '../api.service';
import { BrandingService } from '../branding.service';
import { PomodoroService } from '../pomodoro.service';
import { CambiarPassword } from '../cambiar-password/cambiar-password';

interface NavItem {
  label: string;
  ruta: string;
  icon: NombreIcono;
  /** Permiso que hace falta para ver este item (ADR-029), o alguno de varios; sin permiso, lo ven todos. */
  permiso?: PermisoClave | PermisoClave[];
  grupo: Grupo;
  /** Nombre corto para el riel angosto, donde el espacio es poco. */
  corto?: string;
}

/** El menu se agrupa por para quien es cada cosa, no por modulo tecnico. */
type Grupo = 'Mi espacio' | 'RRHH' | 'Sistema';
const GRUPOS: Grupo[] = ['Mi espacio', 'RRHH', 'Sistema'];


/** Datos que los servicios guardan junto a cada notificacion. */
interface NotifPayload {
  titulo?: string;
  de?: string;
  tipo?: string;
  inicia?: string;
  minutos?: number;
  todoElDia?: boolean;
  anuncioId?: number;
  eventoId?: number;
  tareaId?: number;
  /** Control de la integracion con el ERP (fase 6). */
  diferencias?: number;
  areas?: string[];
  /** Anticipos y prestamos (ADR-059). */
  adelantoId?: number;
  /** Control de cobros (ADR-064). */
  mes?: string;
  mesTexto?: string;
  cantidad?: number;
  total?: string;
  nombres?: string[];
  monto?: string;
  prestamo?: boolean;
  boleta?: string | null;
  documento?: string | null;
  /** Marcas fuera de la oficina y celulares (ADR-066). */
  marcaId?: number;
  celularId?: number;
  fecha?: string;
  hora?: string;
  /** Horas extra (ADR-070): las horas pedidas o aprobadas del aviso. */
  horas?: number;
  alertas?: string[];
  motivo?: string | null;
  estado?: string;
  nombre?: string | null;
  por?: string;
  /** Lo que escribió contabilidad al observar o rechazar un anticipo (ADR-068). */
  nota?: string | null;
  /** Avisos de plata (ADR-068): lo que queda por devolver y lo que no cuadra. */
  debe?: string;
  saldado?: boolean;
  esperado?: string;
  pagado?: string;
}

/** "2026-10-09" → "09/10" */
const diaMes = (f?: string): string => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : '');

/** Un anticipo o prestamo abre su pagina en Solicitudes (ADR-063). */
const rutaAdelanto = (p: NotifPayload): string => (p.adelantoId ? `/permisos/adelantos/${p.adelantoId}` : '/permisos');

/** Los avisos de un mes de la planilla abren Descuentos del mes. */
const rutaDescuentos = (p: NotifPayload): string => (p.mes ? `/descuentos?mes=${p.mes}` : '/descuentos');

/** "la boleta de Ana" / "las boletas de 4 personas (Ana, Luis, Eva...)". */
function boletasDe(p: NotifPayload): string {
  const nombres = p.nombres ?? [];
  if (p.cantidad === 1 && nombres[0]) return `la boleta de ${nombres[0]}`;
  const lista = nombres.length ? ` (${nombres.join(', ')}${(p.cantidad ?? 0) > nombres.length ? '...' : ''})` : '';
  return `las boletas de ${p.cantidad ?? 'varias'} personas${lista}`;
}

/** "el anticipo" / "el préstamo". */
const queAdelanto = (p: NotifPayload): string => (p.prestamo ? 'el préstamo' : 'el anticipo');

/** Los avisos del tablon abren ese anuncio en su detalle. */
function rutaAnuncio(p: NotifPayload): string {
  return p.anuncioId ? `/anuncios?id=${p.anuncioId}` : '/anuncios';
}

/** Los avisos de la agenda abren ese evento (para responder, ver el cambio...) o esa tarea. */
function rutaEvento(p: NotifPayload): string {
  return p.eventoId ? `/agenda?evento=${p.eventoId}` : '/agenda';
}
function rutaTarea(p: NotifPayload): string {
  return p.tareaId ? `/agenda?tarea=${p.tareaId}` : '/agenda';
}

/** "13/10" desde una fecha ISO del payload, o "día" si no vino. */
function diaDe(f: unknown): string {
  return typeof f === 'string' && f.length >= 10 ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : 'día';
}
/** "1 h 30 min" desde las horas del payload. */
function horasDe(h: unknown): string {
  const n = typeof h === 'number' ? h : Number(h);
  if (!Number.isFinite(n) || n <= 0) return 'horas extra';
  const min = Math.round(n * 60);
  const hh = Math.floor(min / 60);
  const mm = min % 60;
  return hh === 0 ? `${mm} min` : mm ? `${hh} h ${mm} min` : `${hh} h`;
}

/**
 * Texto y destino de cada aviso, por plantilla del outbox. El detalle se arma
 * con el payload (titulo, quien, tipo) para que diga de que se trata; si el
 * payload no trae datos (notificaciones viejas), queda el texto generico.
 */
const AVISOS: Record<
  string,
  { titulo: string; detalle: (p: NotifPayload) => string; ruta: string | ((p: NotifPayload) => string) }
> = {
  tarea_asignada: {
    titulo: 'Nueva tarea',
    detalle: (p) =>
      p.titulo
        ? `${p.de ?? 'Alguien'} te asigno: "${p.titulo}".`
        : 'Te asignaron una tarea. Toca para verla.',
    ruta: rutaTarea,
  },
  erp_control: {
    titulo: 'Control del ERP',
    detalle: (p) =>
      p.diferencias
        ? `Anoche, la app y el ERP no coincidieron en ${p.areas?.length ? p.areas.join(', ') : 'algo'}. Toca para ver.`
        : 'El control de anoche encontró algo para revisar. Toca para ver.',
    ruta: '/configuracion?tab=integraciones',
  },
  adelanto_pendiente: {
    titulo: 'Adelanto por aprobar',
    detalle: (p) => (p.de ? `${p.de} pide un anticipo o un préstamo. Toca para revisar.` : 'Hay un anticipo esperando aprobacion.'),
    ruta: rutaAdelanto,
  },
  // Lo que decidió contabilidad en el ERP antes de pagar (ADR-068)
  adelanto_contabilidad: {
    titulo: 'Contabilidad y tu anticipo',
    detalle: (p) =>
      p.estado === 'Aprobado'
        ? 'Contabilidad aceptó el anticipo o préstamo: falta el pago.'
        : p.estado === 'Observado'
          ? `Contabilidad observó el anticipo o préstamo${p.nota ? `: "${p.nota}"` : ''}.`
          : `Contabilidad rechazó el anticipo o préstamo${p.nota ? `: "${p.nota}"` : ''}. Quedó anulado.`,
    ruta: rutaAdelanto,
  },
  // Cada movimiento de plata que se ve en el ERP (ADR-068): a la persona y a RRHH
  adelanto_movimiento: {
    titulo: 'Tu anticipo o préstamo',
    detalle: (p) => {
      const queda = p.saldado ? ' Ya no debes nada.' : p.debe ? ` Te quedan ${p.debe} por devolver.` : '';
      if (p.tipo === 'pago') return `Contabilidad te pagó ${queAdelanto(p)} de ${p.monto ?? ''}. Si no lo recibiste, avisa a RRHH.`;
      if (p.tipo === 'devolucion') return `Se registró tu devolución de ${p.monto ?? ''} en caja o banco.${queda}`;
      return `Se descontaron ${p.monto ?? ''} de tu boleta de ${p.mesTexto ?? 'este mes'}.${queda}`;
    },
    ruta: rutaAdelanto,
  },
  adelanto_movimiento_rrhh: {
    titulo: 'Anticipos y préstamos',
    detalle: (p) => {
      if (p.tipo === 'pago') return `Contabilidad pagó ${queAdelanto(p)} de ${p.de ?? 'alguien'}: ${p.monto ?? ''}.`;
      if (p.tipo === 'devolucion') return `${p.de ?? 'Alguien'} devolvió ${p.monto ?? ''} de ${queAdelanto(p)} en caja o banco.`;
      if (p.cantidad === 1) return `Se descontó la cuota de ${p.nombres?.[0] ?? 'alguien'} en la boleta de ${p.mesTexto ?? ''} (${p.total ?? ''}).`;
      return `Se descontaron ${p.cantidad ?? 'varias'} cuotas en las boletas de ${p.mesTexto ?? ''} (${p.total ?? ''}).`;
    },
    ruta: (p) => (p.adelantoId ? rutaAdelanto(p) : rutaDescuentos(p)),
  },
  adelanto_no_cuadra: {
    titulo: 'Un estado de cuenta no cuadra',
    detalle: (p) =>
      `${queAdelanto(p).replace(/^e/, 'E')} de ${p.de ?? 'alguien'} no cuadra: por sus movimientos debe ${p.debe ?? ''} y por lo que dice el ERP, ${p.esperado ?? ''}${p.pagado && p.monto && p.pagado !== p.monto ? ` (se pagaron ${p.pagado} de ${p.monto} aprobados)` : ''}. Revísalo antes de descontar o pagar.`,
    ruta: rutaAdelanto,
  },
  adelanto_erp_distinto: {
    titulo: 'Un anticipo no coincide con el ERP',
    detalle: (p) =>
      p.motivo === 'no_esta'
        ? `${queAdelanto(p).replace(/^e/, 'E')} de ${p.de ?? 'alguien'} (${p.documento ?? ''}) ya no está en el ERP. La app no lo tocó: revísalo con contabilidad.`
        : `${p.documento ?? 'El documento'} del ERP es de ${p.motivo === 'otra_persona' ? 'otra persona' : 'otra solicitud'}, no ${queAdelanto(p)} de ${p.de ?? 'alguien'}. La app no tomó nada de ahí: revísalo con sistemas.`,
    ruta: rutaAdelanto,
  },
  adelanto_aprobado: {
    titulo: 'Adelanto aprobado',
    detalle: () => 'RRHH aprobó tu pedido. Ahora lo revisa contabilidad y lo paga Tesorería.',
    ruta: rutaAdelanto,
  },
  // Horas extra (ADR-070): las pide la persona por dia, las aprueba RRHH
  hora_extra_pendiente: {
    titulo: 'Horas extra por aprobar',
    detalle: (p) =>
      p.de ? `${p.de} pide el pago de ${horasDe(p.horas)} del ${diaDe(p.fecha)}. Toca para revisar.` : 'Hay horas extra esperando aprobación.',
    ruta: '/permisos?pestana=bandeja',
  },
  hora_extra_aprobada: {
    titulo: 'Horas extra aprobadas',
    detalle: (p) => `RRHH aprobó ${horasDe(p.horas)} del ${diaDe(p.fecha)}: van a la planilla del mes.`,
    ruta: '/permisos',
  },
  hora_extra_rechazada: {
    titulo: 'Horas extra rechazadas',
    detalle: (p) => `RRHH no aprobó las horas extra del ${diaDe(p.fecha)}${p.motivo ? `: "${p.motivo}"` : ''}.`,
    ruta: '/permisos',
  },
  cobros_sin_mandar: {
    titulo: 'Descuentos por mandar',
    detalle: (p) =>
      `${p.cantidad === 1 ? 'Un anticipo o préstamo pagado' : `${p.cantidad ?? 'Varios'} anticipos o préstamos pagados`} sin mandar a la planilla de ${p.mesTexto ?? 'este mes'} (${p.total ?? ''}). Mándalos antes de confirmarla.`,
    ruta: (p) => (p.mes ? `/descuentos?mes=${p.mes}` : '/descuentos'),
  },
  cobro_fuera: {
    titulo: 'Una boleta salió sin descontar',
    detalle: (p) =>
      `La boleta de ${p.mesTexto ?? ''} de ${p.de ?? 'alguien'} se confirmó sin ${p.prestamo ? 'la cuota del préstamo' : 'el anticipo'} (${p.monto ?? ''}).${p.documento ? ` Hay que anular ${p.documento} en el ERP.` : ' Va en la planilla siguiente.'}`,
    ruta: rutaDescuentos,
  },
  // El control de cada dia sobre las sanciones y las boletas (ADR-068)
  descuentos_con_error: {
    titulo: 'Descuentos que no llegaron al ERP',
    detalle: (p) =>
      `Hay descuentos de ${p.mesTexto ?? 'este mes'} que no llegaron al ERP o no se pudieron cambiar, en ${boletasDe(p)}. Vuelve a mandarlos antes de confirmar la planilla.`,
    ruta: rutaDescuentos,
  },
  sanciones_fuera: {
    titulo: 'Una boleta salió sin la sanción',
    detalle: (p) =>
      `${boletasDe(p).replace(/^l/, 'L')} de ${p.mesTexto ?? ''} se ${p.cantidad === 1 ? 'confirmó' : 'confirmaron'} sin el descuento por atrasos o faltas que decidió RRHH.`,
    ruta: rutaDescuentos,
  },
  boleta_dias_distintos: {
    titulo: 'Días sin goce distintos',
    detalle: (p) =>
      `${boletasDe(p).replace(/^l/, 'L')} de ${p.mesTexto ?? ''} no ${p.cantidad === 1 ? 'tiene' : 'tienen'} los mismos días sin goce que la app. Revísalo antes de confirmar la planilla.`,
    ruta: rutaDescuentos,
  },
  marca_fuera_alerta: {
    titulo: 'Marca de afuera para mirar',
    detalle: (p) =>
      `${p.de ?? 'Alguien'} marcó desde el celular el ${diaMes(p.fecha)} a las ${p.hora ?? ''}${p.alertas?.length ? `: ${p.alertas.join('; ').toLowerCase()}` : ''}.`,
    ruta: '/marcas-fuera',
  },
  marca_fuera_rechazada: {
    titulo: 'Marca rechazada',
    detalle: (p) =>
      `${p.por ?? 'Tu jefe'} rechazó tu marca del ${diaMes(p.fecha)} a las ${p.hora ?? ''}${p.motivo ? `: "${p.motivo}"` : ''}. Ese día se recalcula sin ella.`,
    ruta: '/mi-asistencia',
  },
  celular_pedido: {
    titulo: 'Cambio de celular',
    detalle: (p) => `${p.de ?? 'Alguien'} pide marcar desde ${p.nombre ?? 'otro celular'}${p.motivo ? `: "${p.motivo}"` : ''}.`,
    ruta: '/marcas-fuera?tab=celulares',
  },
  celular_resuelto: {
    titulo: 'Tu celular',
    detalle: (p) =>
      p.estado === 'activo'
        ? `Ya puedes marcar desde ${p.nombre ?? 'tu celular nuevo'}.`
        : p.estado === 'revocado'
          ? `${p.nombre ?? 'Tu celular'} ya no está habilitado para marcar.${p.motivo ? ` "${p.motivo}"` : ''}`
          : `RRHH no aprobó ${p.nombre ?? 'el celular'} para marcar.${p.motivo ? ` "${p.motivo}"` : ''}`,
    ruta: '/mi-perfil',
  },
  adelanto_rechazado: {
    titulo: 'Adelanto rechazado',
    detalle: () => 'RRHH rechazo tu pedido. Toca para ver el motivo.',
    ruta: rutaAdelanto,
  },
  permiso_pendiente: {
    titulo: 'Permiso por aprobar',
    detalle: (p) =>
      p.de
        ? `${p.de} pide ${tipoPermiso(p.tipo)}. Toca para revisar.`
        : 'Hay una solicitud esperando tu aprobacion.',
    ruta: '/permisos',
  },
  permiso_pendiente_rrhh: {
    titulo: 'Permiso espera a RRHH',
    detalle: (p) =>
      p.de
        ? `La solicitud de ${p.de} (${tipoPermiso(p.tipo)}) espera revision final.`
        : 'Una solicitud aprobada por el jefe espera revision final.',
    ruta: '/permisos',
  },
  permiso_avanza: {
    titulo: 'Tu permiso avanza',
    detalle: (p) =>
      `Tu solicitud${p.tipo ? ` de ${tipoPermiso(p.tipo)}` : ''} paso a la siguiente etapa.`,
    ruta: '/permisos',
  },
  permiso_aprobado: {
    titulo: 'Permiso aprobado',
    detalle: (p) => `Tu solicitud${p.tipo ? ` de ${tipoPermiso(p.tipo)}` : ''} fue aprobada.`,
    ruta: '/permisos',
  },
  permiso_rechazado: {
    titulo: 'Permiso rechazado',
    detalle: (p) =>
      `Tu solicitud${p.tipo ? ` de ${tipoPermiso(p.tipo)}` : ''} fue rechazada. Toca para ver el motivo.`,
    ruta: '/permisos',
  },
  cita_reservada: {
    titulo: 'Cita reservada',
    detalle: (p) =>
      p.de && p.titulo
        ? `${p.de} reservo "${p.titulo}"${cuandoCita(p.inicia)}.`
        : 'Alguien reservo un horario contigo. Toca para verla.',
    ruta: rutaEvento,
  },
  evento_invitacion: {
    titulo: 'Invitacion a evento',
    detalle: (p) =>
      p.titulo
        ? `${p.de ?? 'Alguien'} te invito a "${p.titulo}". Toca para responder.`
        : 'Te invitaron a un evento. Toca para responder.',
    ruta: rutaEvento,
  },
  evento_actualizado: {
    titulo: 'Evento actualizado',
    detalle: (p) =>
      p.titulo ? `Cambio el horario de "${p.titulo}".` : 'Cambio el horario de un evento tuyo.',
    ruta: rutaEvento,
  },
  evento_cancelado: {
    titulo: 'Evento cancelado',
    detalle: (p) =>
      p.titulo ? `Se cancelo "${p.titulo}".` : 'Se cancelo un evento al que estabas invitado.',
    ruta: '/agenda',
  },
  evento_recordatorio: {
    titulo: 'Recordatorio',
    detalle: (p) =>
      p.titulo ? `"${p.titulo}" ${cuandoRecordatorio(p)}.` : 'Tenes un evento pronto. Toca para verlo.',
    ruta: rutaEvento,
  },
  anuncio_nuevo: {
    titulo: 'Nuevo anuncio',
    detalle: (p) =>
      p.titulo
        ? `${p.de ?? 'Alguien'} publico: "${p.titulo}".`
        : 'Hay un anuncio nuevo en el tablon.',
    ruta: rutaAnuncio,
  },
  anuncio_comentario: {
    titulo: 'Comentario nuevo',
    detalle: (p) =>
      p.titulo
        ? `${p.de ?? 'Alguien'} comento tu anuncio "${p.titulo}".`
        : 'Comentaron un anuncio tuyo.',
    ruta: rutaAnuncio,
  },
  anuncio_recordatorio: {
    titulo: 'Anuncio sin leer',
    detalle: (p) =>
      p.titulo
        ? `${p.de ?? 'Alguien'} te recuerda leer "${p.titulo}".`
        : 'Tenes un anuncio sin leer en el tablon.',
    ruta: rutaAnuncio,
  },
};

/** 'licencia_medica' -> 'licencia medica'. */
function tipoPermiso(t?: string): string {
  return (t ?? 'permiso').replace(/_/g, ' ');
}

/** ISO -> ' para el 21/08 a las 09:00' en hora local (vacio si no hay fecha). */
/** "empieza en 15 minutos", "es manana", "empieza en 2 horas": segun los minutos del recordatorio. */
function cuandoRecordatorio(p: NotifPayload): string {
  const m = p.minutos ?? 0;
  if (m === 0) return 'empieza ahora';
  if (m < 60) return `empieza en ${m} minutos`;
  if (m < 1440) return `empieza en ${Math.round(m / 60)} ${m < 120 ? 'hora' : 'horas'}`;
  if (m === 1440) return p.todoElDia ? 'es manana' : 'es manana a esta hora';
  return `es en ${Math.round(m / 1440)} dias`;
}

function cuandoCita(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const dos = (n: number) => String(n).padStart(2, '0');
  return ` para el ${dos(d.getDate())}/${dos(d.getMonth() + 1)} a las ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}

interface NotifDto {
  id: number;
  plantilla: string;
  payload: NotifPayload | null;
  leida: string | null;
  creado: string;
}

/** Plantilla + payload -> titulo, detalle y ruta listos para mostrar. */
function resolverAviso(n: NotifDto): { titulo: string; detalle: string; ruta: string } {
  const aviso = AVISOS[n.plantilla];
  if (!aviso) return { titulo: 'Notificacion', detalle: 'Tenes una novedad.', ruta: '/permisos' };
  const p = n.payload ?? {};
  return {
    titulo: aviso.titulo,
    detalle: aviso.detalle(p),
    ruta: typeof aviso.ruta === 'function' ? aviso.ruta(p) : aviso.ruta,
  };
}

/** Item ya resuelto para pintar en el panel de la campana. */
interface AvisoPanel {
  id: number;
  titulo: string;
  detalle: string;
  ruta: string;
  cuando: string;
  sinLeer: boolean;
}

const NAV_ITEMS: NavItem[] = [
  // Lo que cada persona usa para si misma
  { label: 'Inicio', ruta: '/inicio', icon: 'inicio', grupo: 'Mi espacio' },
  { label: 'Agenda', ruta: '/agenda', icon: 'agenda', grupo: 'Mi espacio' },
  { label: 'Anuncios', ruta: '/anuncios', icon: 'tablon', grupo: 'Mi espacio' },
  {
    label: 'Mi asistencia',
    ruta: '/mi-asistencia',
    corto: 'Asistencia',
    icon: 'reloj',
    grupo: 'Mi espacio',
  },
  {
    label: 'Mi perfil',
    ruta: '/mi-perfil',
    corto: 'Perfil',
    icon: 'usuario',
    grupo: 'Mi espacio',
  },
  {
    // Un solo lugar para pedir y seguir permisos, vacaciones, anticipos y prestamos (ADR-063)
    label: 'Solicitudes',
    ruta: '/permisos',
    corto: 'Solicitudes',
    icon: 'calendario',
    grupo: 'Mi espacio',
  },

  // El trabajo de RRHH y de los jefes sobre la gente
  {
    label: 'Dashboard',
    ruta: '/dashboard',
    icon: 'panel',
    permiso: 'reportes.ver',
    grupo: 'RRHH',
  },
  {
    label: 'Reportes',
    ruta: '/reportes',
    icon: 'documento',
    permiso: 'reportes.ver',
    grupo: 'RRHH',
  },
  {
    label: 'Timesheet',
    ruta: '/timesheet',
    icon: 'calendario-mes',
    permiso: 'reportes.ver',
    grupo: 'RRHH',
  },
  { label: 'Empleados', ruta: '/empleados', icon: 'personas', permiso: 'empleados.gestionar', grupo: 'RRHH' },
  // Las marcas desde el celular las revisan el jefe (su gente) y RRHH (ADR-066)
  {
    label: 'Marcas de afuera',
    ruta: '/marcas-fuera',
    corto: 'Afuera',
    icon: 'ubicacion',
    permiso: ['marcas.fuera.revisar', 'permisos.aprobar'],
    grupo: 'RRHH',
  },
  // Las sanciones del articulo 45 y los adelantos, a la planilla del ERP (ADR-061)
  { label: 'Descuentos', ruta: '/descuentos', icon: 'recibo', permiso: 'descuentos.gestionar', grupo: 'RRHH' },

  // Lo que sostiene el sistema
  { label: 'Equipos', ruta: '/equipos', icon: 'monitor', permiso: 'equipos.gestionar', grupo: 'Sistema' },
  {
    label: 'Configuracion',
    ruta: '/configuracion',
    corto: 'Config',
    icon: 'ajustes',
    permiso: 'configuracion.gestionar',
    grupo: 'Sistema',
  },
];

@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    LucideAngularModule,
    Icono,
    ToastModule,
    PopoverModule,
    DatePipe,
    CambiarPassword,
  ],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
})
export class Shell implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  protected readonly marca = inject(BrandingService);
  protected readonly pomo = inject(PomodoroService);
  private readonly router = inject(Router);
  private readonly avisos = inject(MessageService);
  private timer: ReturnType<typeof setInterval> | undefined;

  protected readonly BellIcon = BellIcon;
  protected readonly KeyIcon = KeyIcon;

  /** Agenda, Inicio y Configuracion (el organigrama es ancho) usan la pantalla completa. */
  private readonly rutaActual = signal(this.router.url);
  /** En el Inicio el saludo grande esta en la pagina: la barra no lo repite. */
  protected readonly esInicio = computed(() => this.rutaActual().startsWith('/inicio'));
  protected readonly pantallaCompleta = computed(
    () =>
      ['/agenda', '/inicio', '/configuracion', '/anuncios', '/mi-asistencia'].some((r) => this.rutaActual().startsWith(r)) ||
      // Permisos y Vacaciones v2 (ADR-060): todo lo de /permisos usa el ancho completo
      this.rutaActual().startsWith('/permisos') ||
      this.rutaActual().startsWith('/descuentos'),
  );

  protected readonly bandeja = signal(0);
  /** Marcas del celular por revisar y cambios de celular por aprobar (ADR-066). */
  protected readonly afuera = signal(0);

  /** El numerito rojo de un item del menu. */
  protected numero(ruta: string): number {
    if (ruta === '/permisos') return this.bandeja();
    if (ruta === '/marcas-fuera') return this.afuera();
    return 0;
  }

  protected readonly noLeidas = signal(0);
  protected readonly cambiarClave = signal(false);

  async ngOnInit(): Promise<void> {
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.rutaActual.set(e.urlAfterRedirects);
    });
    void this.marca.cargar();
    await this.refrescarBadges();
    this.timer = setInterval(() => void this.refrescarBadges(), 30_000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  protected readonly panelNotif = signal<AvisoPanel[]>([]);
  protected readonly cargandoNotif = signal(false);

  /**
   * La campana abre el panel con la lista (fecha y hora incluidas). Lo no
   * leido se resalta y recien despues se marca como visto: el badge se apaga
   * al abrir, como en cualquier app de mensajes.
   */
  protected async abrirPanelNotif(): Promise<void> {
    this.cargandoNotif.set(true);
    try {
      const lista = await this.api.get<NotifDto[]>('/notificaciones');
      this.panelNotif.set(
        lista.map((n) => ({ id: n.id, ...resolverAviso(n), cuando: n.creado, sinLeer: !n.leida })),
      );
      if (this.noLeidas() > 0) {
        await this.api.post('/notificaciones/leidas', {}).catch(() => undefined);
        this.noLeidas.set(0);
      }
    } finally {
      this.cargandoNotif.set(false);
    }
  }

  protected async irAviso(aviso: AvisoPanel, cerrar: () => void): Promise<void> {
    cerrar();
    await this.router.navigateByUrl(aviso.ruta);
  }

  private async refrescarBadges(): Promise<void> {
    try {
      const r = await this.api.get<{ bandeja: number; noLeidas: number }>(
        '/notificaciones/resumen',
      );
      this.bandeja.set(r.bandeja);
      this.noLeidas.set(r.noLeidas);
      if (this.auth.tiene('marcas.fuera.revisar') || this.auth.tiene('permisos.aprobar')) {
        const a = await this.api
          .get<{ porRevisar: number; celulares: number }>('/marcas-fuera/resumen')
          .catch(() => null);
        this.afuera.set(a ? a.porRevisar + a.celulares : 0);
      }
      if (r.noLeidas > 0) await this.avisarNuevas();
    } catch {
      // sin drama: se reintenta en el proximo tick
    }
  }

  /**
   * Avisos emergentes (estilo mensaje entrante): cada notificacion nueva se
   * muestra una sola vez como toast clickeable. El "ya visto" se recuerda por
   * usuario en localStorage para no repetirlos al recargar.
   */
  private async avisarNuevas(): Promise<void> {
    const lista = await this.api.get<NotifDto[]>('/notificaciones');
    const clave = `gx-notif-vista:${this.auth.usuario()?.id ?? 0}`;
    const base = Number(localStorage.getItem(clave) ?? 0);
    const nuevas = lista.filter((n) => !n.leida && n.id > base);
    const maxId = lista.reduce((m, n) => Math.max(m, n.id), base);
    localStorage.setItem(clave, String(maxId));

    for (const n of nuevas.slice(0, 3)) {
      const aviso = resolverAviso(n);
      this.avisos.add({
        key: 'notif',
        severity: 'info',
        summary: aviso.titulo,
        detail: aviso.detalle,
        life: 8000,
        data: { ruta: aviso.ruta },
      });
    }
    if (nuevas.length > 3) {
      this.avisos.add({
        key: 'notif',
        severity: 'info',
        summary: `Y ${nuevas.length - 3} novedades mas`,
        detail: 'Toca la campana para ver todo.',
        life: 8000,
        data: { ruta: '/permisos' },
      });
    }
  }

  /** Click en el aviso: navega a donde corresponde y limpia los emergentes. */
  protected async abrirAviso(mensaje: ToastMessageOptions): Promise<void> {
    this.avisos.clear('notif');
    const ruta = (mensaje.data as { ruta?: string } | undefined)?.ruta ?? '/permisos';
    await this.router.navigateByUrl(ruta);
  }

  /** En celular: barra inferior con lo propio y el resto detras de "Mas". */
  protected readonly panelMovil = signal(false);
  protected readonly grupoPrincipal = computed(() => this.grupos()[0]?.items ?? []);
  protected readonly otrosGrupos = computed(() => this.grupos().slice(1));

  protected readonly grupos = computed(() => {
    const usuario = this.auth.usuario();
    if (!usuario) return [];
    const visibles = NAV_ITEMS.filter((i) => !i.permiso || [i.permiso].flat().some((p) => this.auth.tiene(p)));
    return GRUPOS.map((nombre) => ({
      nombre,
      items: visibles.filter((i) => i.grupo === nombre),
    })).filter((g) => g.items.length > 0);
  });

  protected readonly rolLabel = computed(() => {
    const rol = this.auth.rol();
    return rol ? ROL_LABEL[rol] : '';
  });

  /** Solo el primer nombre, para el saludo de la barra superior. */
  protected readonly primerNombre = computed(() => {
    const u = this.auth.usuario();
    const nombre = u?.nombreCompleto?.trim() || u?.email?.split('@')[0] || '';
    return nombre.split(/[\s.]+/)[0] ?? '';
  });

  protected readonly iniciales = computed(() => {
    const nombre = this.auth.usuario()?.nombreCompleto ?? this.auth.usuario()?.email ?? '';
    return nombre
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('');
  });

  protected async cerrarSesion(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }
}
