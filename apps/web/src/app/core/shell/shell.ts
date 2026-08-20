import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { BellIcon, KeyIcon, LucideAngularModule } from 'lucide-angular';
import { Icono } from '../icono';
import type { NombreIcono } from '../iconos';
import { MessageService, type ToastMessageOptions } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { PopoverModule } from 'primeng/popover';
import { ROL_LABEL, type Rol } from '@asistencia/shared';
import { AuthService } from '../auth.service';
import { ApiService } from '../api.service';
import { BrandingService } from '../branding.service';
import { CambiarPassword } from '../cambiar-password/cambiar-password';

interface NavItem {
  label: string;
  ruta: string;
  icon: NombreIcono;
  /** roles que ven este item (doc 02 § 3) */
  roles: Rol[];
  grupo: Grupo;
  /** Nombre corto para el riel angosto, donde el espacio es poco. */
  corto?: string;
}

/** El menu se agrupa por para quien es cada cosa, no por modulo tecnico. */
type Grupo = 'Mi espacio' | 'RRHH' | 'Sistema';
const GRUPOS: Grupo[] = ['Mi espacio', 'RRHH', 'Sistema'];

const TODOS: Rol[] = ['trabajador', 'jefe_area', 'rrhh', 'admin'];
const GESTION: Rol[] = ['rrhh', 'admin'];

/** Texto y destino de cada aviso emergente, por plantilla del outbox. */
const AVISOS: Record<string, { titulo: string; detalle: string; ruta: string }> = {
  tarea_asignada: {
    titulo: 'Nueva tarea',
    detalle: 'Te asignaron una tarea. Toca para verla.',
    ruta: '/agenda',
  },
  permiso_pendiente: {
    titulo: 'Permiso por aprobar',
    detalle: 'Hay una solicitud esperando tu aprobacion.',
    ruta: '/permisos',
  },
  permiso_pendiente_rrhh: {
    titulo: 'Permiso espera a RRHH',
    detalle: 'Una solicitud aprobada por el jefe espera revision final.',
    ruta: '/permisos',
  },
  permiso_avanza: {
    titulo: 'Tu permiso avanza',
    detalle: 'Tu solicitud paso a la siguiente etapa.',
    ruta: '/permisos',
  },
  permiso_aprobado: {
    titulo: 'Permiso aprobado',
    detalle: 'Tu solicitud fue aprobada.',
    ruta: '/permisos',
  },
  permiso_rechazado: {
    titulo: 'Permiso rechazado',
    detalle: 'Tu solicitud fue rechazada. Toca para ver el motivo.',
    ruta: '/permisos',
  },
  cita_reservada: {
    titulo: 'Cita reservada',
    detalle: 'Alguien reservo un horario contigo. Toca para verla.',
    ruta: '/agenda',
  },
  evento_invitacion: {
    titulo: 'Invitacion a evento',
    detalle: 'Te invitaron a un evento. Toca para responder.',
    ruta: '/agenda',
  },
  evento_actualizado: {
    titulo: 'Evento actualizado',
    detalle: 'Cambio el horario de un evento tuyo.',
    ruta: '/agenda',
  },
  evento_cancelado: {
    titulo: 'Evento cancelado',
    detalle: 'Se cancelo un evento al que estabas invitado.',
    ruta: '/agenda',
  },
};

interface NotifDto {
  id: number;
  plantilla: string;
  leida: string | null;
  creado: string;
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
  { label: 'Inicio', ruta: '/inicio', icon: 'inicio', roles: TODOS, grupo: 'Mi espacio' },
  { label: 'Agenda', ruta: '/agenda', icon: 'agenda', roles: TODOS, grupo: 'Mi espacio' },
  {
    label: 'Mi asistencia',
    ruta: '/mi-asistencia',
    corto: 'Asistencia',
    icon: 'reloj',
    roles: TODOS,
    grupo: 'Mi espacio',
  },
  {
    label: 'Mi perfil',
    ruta: '/mi-perfil',
    corto: 'Perfil',
    icon: 'usuario',
    roles: TODOS,
    grupo: 'Mi espacio',
  },
  { label: 'Permisos', ruta: '/permisos', icon: 'calendario', roles: TODOS, grupo: 'Mi espacio' },

  // El trabajo de RRHH y de los jefes sobre la gente
  {
    label: 'Dashboard',
    ruta: '/dashboard',
    icon: 'panel',
    roles: ['jefe_area', ...GESTION],
    grupo: 'RRHH',
  },
  {
    label: 'Reportes',
    ruta: '/reportes',
    icon: 'documento',
    roles: ['jefe_area', ...GESTION],
    grupo: 'RRHH',
  },
  {
    label: 'Timesheet',
    ruta: '/timesheet',
    icon: 'calendario-mes',
    roles: ['jefe_area', ...GESTION],
    grupo: 'RRHH',
  },
  { label: 'Empleados', ruta: '/empleados', icon: 'personas', roles: GESTION, grupo: 'RRHH' },

  // Lo que sostiene el sistema
  { label: 'Equipos', ruta: '/equipos', icon: 'monitor', roles: ['admin'], grupo: 'Sistema' },
  {
    label: 'Configuracion',
    ruta: '/configuracion',
    corto: 'Config',
    icon: 'ajustes',
    roles: ['admin'],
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
  private readonly router = inject(Router);
  private readonly avisos = inject(MessageService);
  private timer: ReturnType<typeof setInterval> | undefined;

  protected readonly BellIcon = BellIcon;
  protected readonly KeyIcon = KeyIcon;

  /** La agenda usa la pantalla completa, como Google Calendar. */
  private readonly rutaActual = signal(this.router.url);
  protected readonly pantallaCompleta = computed(() => this.rutaActual().startsWith('/agenda'));

  protected readonly bandeja = signal(0);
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
        lista.map((n) => {
          const aviso = AVISOS[n.plantilla] ?? {
            titulo: 'Notificacion',
            detalle: 'Tenes una novedad.',
            ruta: '/permisos',
          };
          return { id: n.id, ...aviso, cuando: n.creado, sinLeer: !n.leida };
        }),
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
      const aviso = AVISOS[n.plantilla] ?? {
        titulo: 'Notificacion',
        detalle: 'Tenes una novedad. Toca para verla.',
        ruta: '/permisos',
      };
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
    const rol = this.auth.rol();
    if (!rol) return [];
    const visibles = NAV_ITEMS.filter((i) => i.roles.includes(rol));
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
