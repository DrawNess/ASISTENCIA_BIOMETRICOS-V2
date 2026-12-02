import { Component, OnDestroy, OnInit, computed, inject, signal, effect } from '@angular/core';
import { DatePipe } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { BellIcon, ClockIcon, KeyIcon, LogOutIcon, LucideAngularModule, SettingsIcon, SmartphoneIcon, UserIcon, UserRoundPlusIcon, UsersIcon } from 'lucide-angular';
import { Icono } from '../icono';
import type { NombreIcono } from '../iconos';
import { MessageService, type ToastMessageOptions } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { PopoverModule } from 'primeng/popover';
import { ROL_LABEL, type PermisoClave } from '@asistencia/shared';
import { AuthService } from '../auth.service';
import { ApiService } from '../api.service';
import { BrandingService } from '../branding.service';
import { sincronizarFotoCuenta } from '../cuentas-recientes';
import { PomodoroService } from '../pomodoro.service';
import { AvisosService } from '../avisos.service';
import { UsoService } from '../uso.service';
import { resolverAviso, type NotifDto } from '../avisos';
import { CambiarPassword } from '../cambiar-password/cambiar-password';
import { TerminosDialogo } from '../../features/terminos/terminos-dialogo';
import { Avatar } from '../avatar';

interface NavItem {
  label: string;
  ruta: string;
  icon: NombreIcono;
  /** Permiso que hace falta para ver este item (ADR-029), o alguno de varios; sin permiso, lo ven todos. */
  permiso?: PermisoClave | PermisoClave[];
  grupo: Grupo;
  /** Nombre corto para el riel angosto, donde el espacio es poco. */
  corto?: string;
  /** Solo para quien imprime alguna hoja para firmar (ADR-133): lo dice la API, no un permiso. */
  soloConFirmas?: boolean;
}

/** El menu se agrupa por para quien es cada cosa, no por modulo tecnico. */
type Grupo = 'Mi espacio' | 'RR.HH.' | 'Sistema';
const GRUPOS: Grupo[] = ['Mi espacio', 'RR.HH.', 'Sistema'];


/** Datos que los servicios guardan junto a cada notificacion. */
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
    grupo: 'RR.HH.',
  },
  // Dashboard y Reportes son de RR.HH. (reportes.ver); el jefe de area tiene el Timesheet de su
  // gente (reportes.equipo, ADR-086) y de cada persona solo vacaciones y permisos.
  {
    label: 'Reportes',
    ruta: '/reportes',
    icon: 'documento',
    permiso: 'reportes.ver',
    grupo: 'RR.HH.',
  },
  {
    label: 'Timesheet',
    ruta: '/timesheet',
    icon: 'calendario-mes',
    permiso: ['reportes.ver', 'reportes.equipo'],
    grupo: 'RR.HH.',
  },
  // La asistencia del mes para que cada persona la firme (ADR-133): el responsable de cada
  // sucursal, el jefe directo en LPZ y RR.HH.
  { label: 'Para firmar', ruta: '/firmas', corto: 'Firmar', icon: 'documento', grupo: 'RR.HH.', soloConFirmas: true },
  { label: 'Empleados', ruta: '/empleados', icon: 'personas', permiso: 'empleados.gestionar', grupo: 'RR.HH.' },
  // Las marcas desde el celular las revisan el jefe (su gente) y RRHH (ADR-066)
  {
    label: 'Marcas de afuera',
    ruta: '/marcas-fuera',
    corto: 'Afuera',
    icon: 'ubicacion',
    permiso: ['marcas.fuera.revisar', 'permisos.aprobar'],
    grupo: 'RR.HH.',
  },
  // RR.HH. registra las horas extra dia por dia (ADR-136)
  { label: 'Horas extra', ruta: '/horas-extra', corto: 'Extras', icon: 'reloj', permiso: 'permisos.gestionar', grupo: 'RR.HH.' },
  // Otro horario por unas fechas para unas personas: una feria (ADR-138)
  { label: 'Horarios especiales', ruta: '/horarios-especiales', corto: 'Especial', icon: 'agenda', permiso: 'horarios.especiales', grupo: 'RR.HH.' },
  // Un dia con tolerancia por un paro o una marcha (ADR-134)
  { label: 'Tolerancias', ruta: '/tolerancias', corto: 'Tolerancia', icon: 'calendario', permiso: 'tolerancias.dia', grupo: 'RR.HH.' },
  // Las sanciones del articulo 45 y los adelantos, a la planilla del ERP (ADR-061)
  { label: 'Descuentos', ruta: '/descuentos', icon: 'recibo', permiso: 'descuentos.gestionar', grupo: 'RR.HH.' },

  // Lo que sostiene el sistema
  // Configuración, Mi perfil y Cerrar sesión viven en el menú de la cuenta (ADR-079); acá no se repiten
  // Biométricos vive en Configuración → Biométricos (2026-10-20)
];

@Component({
  selector: 'app-shell',
  imports: [
    Avatar,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    LucideAngularModule,
    Icono,
    ToastModule,
    PopoverModule,
    DatePipe,
    CambiarPassword,
    TerminosDialogo,
  ],
  templateUrl: './shell.html',
  styleUrl: './shell.css',
})
export class Shell implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  protected readonly marca = inject(BrandingService);
  protected readonly pomo = inject(PomodoroService);
  // Se inyecta aqui, en un campo: inject() dentro de ngOnInit lanza NG0203 (no es contexto de
  // inyeccion) y cortaba el arranque del shell: ni la marca de la empresa ni la medicion de uso
  // (2026-10-17 a 2026-10-23, ADR-072).
  private readonly uso = inject(UsoService);
  private readonly router = inject(Router);
  private readonly avisos = inject(MessageService);
  private readonly notif = inject(AvisosService);
  private timer: ReturnType<typeof setInterval> | undefined;

  protected readonly BellIcon = BellIcon;
  protected readonly KeyIcon = KeyIcon;
  protected readonly UserIcon = UserIcon;
  protected readonly UsersIcon = UsersIcon;
  protected readonly ClockIcon = ClockIcon;
  protected readonly SettingsIcon = SettingsIcon;
  protected readonly SmartphoneIcon = SmartphoneIcon;
  protected readonly LogOutIcon = LogOutIcon;
  protected readonly UserRoundPlusIcon = UserRoundPlusIcon;

  /** El menu de la cuenta, detras del avatar (2026-10-19). */
  protected readonly menuAbierto = signal(false);
  /** Mi equipo / Horario de todos: quien ve a toda la empresa o tiene gente a cargo (como la API de /equipo). */
  protected readonly puedeVerEquipo = computed(() => this.auth.tiene('reportes.ver') || this.auth.tiene('agenda.equipo') || this.auth.tiene('permisos.aprobar'));
  protected readonly veTodaLaEmpresa = computed(() => this.auth.tiene('reportes.ver'));
  protected readonly puedeConfigurar = computed(() => this.auth.tiene('configuracion.gestionar'));
  /** Imprime alguna hoja para firmar (ADR-133): RR.HH. siempre, y el responsable de sucursal o el jefe directo si tiene gente. */
  protected readonly conFirmas = signal(false);

  /** Agenda, Inicio y Configuracion (el organigrama es ancho) usan la pantalla completa. */
  private readonly rutaActual = signal(this.router.url);
  /** En el Inicio el saludo grande esta en la pagina: la barra no lo repite. */
  protected readonly esInicio = computed(() => this.rutaActual().startsWith('/inicio'));
  protected readonly pantallaCompleta = computed(
    () =>
      ['/agenda', '/inicio', '/configuracion', '/anuncios', '/mi-asistencia', '/mi-perfil', '/mi-equipo', '/timesheet', '/reportes'].some((r) => this.rutaActual().startsWith(r)) ||
      // El directorio de Empleados y la página de cada persona (pestañas) usan todo el ancho (ADR-079)
      /^\/empleados(\?|$)/.test(this.rutaActual()) ||
      // La ficha de asistencia de una persona en Reportes usa todo el ancho (ADR-081)
      /^\/reportes\/empleado\/\d+(\?|$)/.test(this.rutaActual()) ||
      /^\/empleados\/\d+/.test(this.rutaActual()) ||
      // Permisos y Vacaciones v2 (ADR-060): todo lo de /permisos usa el ancho completo
      this.rutaActual().startsWith('/permisos') ||
      this.rutaActual().startsWith('/descuentos'),
  );

  /** Los numeritos (bandeja, campana, lo de afuera) viven en AvisosService: el Inicio los lee de ahi. */
  protected readonly bandeja = this.notif.bandeja;
  protected readonly noLeidas = this.notif.noLeidas;
  protected readonly afuera = computed(() => this.notif.afuera().porRevisar + this.notif.afuera().celulares);

  /** El numerito rojo de un item del menu. */
  protected numero(ruta: string): number {
    if (ruta === '/permisos') return this.bandeja();
    if (ruta === '/marcas-fuera') return this.afuera();
    return 0;
  }

  protected readonly cambiarClave = signal(false);
  /** Entró con la clave inicial del admin (ADR-093): el diálogo se abre solo y no se puede cerrar. */
  protected readonly claveObligatoria = computed(() => this.auth.usuario()?.debeCambiarClave === true);
  private readonly _abrirClave = effect(() => {
    if (this.claveObligatoria()) this.cambiarClave.set(true);
  });

  async ngOnInit(): Promise<void> {
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.rutaActual.set(e.urlAfterRedirects);
    });
    // Que pantallas abre cada persona (ADR-072): empieza con la sesion y sigue mientras dure.
    this.uso.iniciar();
    // La marca de la empresa (logo e isotipo de Configuracion), en cada carga de la pagina.
    void this.marca.cargar();
    // Si la foto de perfil cambio (aqui, en la app o por RR.HH.), la miniatura del login se renueva.
    void sincronizarFotoCuenta(this.auth.usuario());
    void this.api
      .get<{ hojas: unknown[] }>('/reportes/firmas')
      .then((r) => this.conFirmas.set(r.hojas.length > 0))
      .catch(() => undefined);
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
      const lista = await this.notif.cargarLista();
      this.panelNotif.set(
        lista.map((n) => ({ id: n.id, ...resolverAviso(n), cuando: n.creado, sinLeer: !n.leida })),
      );
      if (this.noLeidas() > 0) await this.notif.marcarLeidas();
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
      const nuevas = await this.notif.refrescar();
      if (nuevas.length) this.avisarNuevas(nuevas);
    } catch {
      // sin drama: se reintenta en el proximo tick
    }
  }

  /**
   * Avisos emergentes (estilo mensaje entrante): cada notificacion nueva se
   * muestra una sola vez como toast clickeable. Cuales son nuevas lo decide
   * AvisosService (recuerda la ultima vista por usuario en localStorage).
   */
  private avisarNuevas(nuevas: NotifDto[]): void {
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
        summary: `Y ${nuevas.length - 3} novedades más`,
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
    const visibles = NAV_ITEMS.filter(
      (i) => (!i.permiso || [i.permiso].flat().some((p) => this.auth.tiene(p))) && (!i.soloConFirmas || this.conFirmas()),
    );
    return GRUPOS.map((nombre) => ({
      nombre,
      items: visibles.filter((i) => i.grupo === nombre),
    })).filter((g) => g.items.length > 0);
  });

  protected readonly rolLabel = computed(() => {
    const rol = this.auth.rol();
    return rol ? ROL_LABEL[rol] : '';
  });

  /** Solo el primer nombre, para el saludo de la barra superior ("Jhammil", aunque la ficha lo tenga en mayúsculas). */
  protected readonly primerNombre = computed(() => {
    const u = this.auth.usuario();
    const nombre = u?.nombreCompleto?.trim() || u?.email?.split('@')[0] || '';
    return conMayusculaInicial(nombre.split(/[\s.]+/)[0] ?? '');
  });

  protected readonly nombreUsuario = computed(() => this.auth.usuario()?.nombreCompleto || this.auth.usuario()?.email || '');
  /** El nombre completo como se escribe, para el menu de la cuenta. */
  protected readonly nombreBonito = computed(() => this.nombreUsuario().split(/\s+/).map(conMayusculaInicial).join(' '));

  protected async cerrarSesion(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }

  /** "Cambiar de cuenta": sale y va al login, que ofrece las cuentas usadas en este navegador. */
  protected async cambiarDeCuenta(): Promise<void> {
    await this.auth.logout();
    await this.router.navigate(['/login'], { queryParams: { otra: 1 } });
  }
}

/** "JHAMMIL" → "Jhammil"; deja como esta lo que ya viene bien escrito ("de", "McGregor"). */
function conMayusculaInicial(palabra: string): string {
  if (!palabra) return '';
  if (palabra !== palabra.toUpperCase()) return palabra;
  return palabra.charAt(0).toLocaleUpperCase('es') + palabra.slice(1).toLocaleLowerCase('es');
}
