import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import {
  BellIcon,
  CalendarIcon,
  ClockIcon,
  CalendarDaysIcon,
  FileTextIcon,
  HouseIcon,
  KeyIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  LucideAngularModule,
  LucideIconData,
  MenuIcon,
  MonitorIcon,
  SettingsIcon,
  UserIcon,
  UsersIcon,
} from 'lucide-angular';
import { ToastModule } from 'primeng/toast';
import { ROL_LABEL, type Rol } from '@asistencia/shared';
import { AuthService } from '../auth.service';
import { ApiService } from '../api.service';
import { BrandingService } from '../branding.service';
import { CambiarPassword } from '../cambiar-password/cambiar-password';

interface NavItem {
  label: string;
  ruta: string;
  icon: LucideIconData;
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

const NAV_ITEMS: NavItem[] = [
  // Lo que cada persona usa para si misma
  { label: 'Inicio', ruta: '/inicio', icon: HouseIcon, roles: TODOS, grupo: 'Mi espacio' },
  {
    label: 'Mi asistencia',
    ruta: '/mi-asistencia',
    corto: 'Asistencia',
    icon: ClockIcon,
    roles: TODOS,
    grupo: 'Mi espacio',
  },
  {
    label: 'Mi perfil',
    ruta: '/mi-perfil',
    corto: 'Perfil',
    icon: UserIcon,
    roles: TODOS,
    grupo: 'Mi espacio',
  },
  { label: 'Permisos', ruta: '/permisos', icon: CalendarIcon, roles: TODOS, grupo: 'Mi espacio' },

  // El trabajo de RRHH y de los jefes sobre la gente
  {
    label: 'Dashboard',
    ruta: '/dashboard',
    icon: LayoutDashboardIcon,
    roles: ['jefe_area', ...GESTION],
    grupo: 'RRHH',
  },
  {
    label: 'Reportes',
    ruta: '/reportes',
    icon: FileTextIcon,
    roles: ['jefe_area', ...GESTION],
    grupo: 'RRHH',
  },
  {
    label: 'Timesheet',
    ruta: '/timesheet',
    icon: CalendarDaysIcon,
    roles: ['jefe_area', ...GESTION],
    grupo: 'RRHH',
  },
  { label: 'Empleados', ruta: '/empleados', icon: UsersIcon, roles: GESTION, grupo: 'RRHH' },

  // Lo que sostiene el sistema
  { label: 'Equipos', ruta: '/equipos', icon: MonitorIcon, roles: ['admin'], grupo: 'Sistema' },
  {
    label: 'Configuracion',
    ruta: '/configuracion',
    corto: 'Config',
    icon: SettingsIcon,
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
    ToastModule,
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
  private timer: ReturnType<typeof setInterval> | undefined;

  protected readonly MenuIcon = MenuIcon;
  protected readonly BellIcon = BellIcon;
  protected readonly LogOutIcon = LogOutIcon;
  protected readonly KeyIcon = KeyIcon;

  /** Fijado con el boton (se recuerda entre sesiones), como en YouTube. */
  protected readonly menuFijo = signal(localStorage.getItem('gx-menu') === 'abierto');
  /** Asomado al pasar el mouse, sin fijarlo. */
  private readonly menuHover = signal(false);
  protected readonly menuAbierto = computed(() => this.menuFijo() || this.menuHover());
  protected readonly bandeja = signal(0);
  protected readonly noLeidas = signal(0);
  protected readonly cambiarClave = signal(false);

  async ngOnInit(): Promise<void> {
    void this.marca.cargar();
    await this.refrescarBadges();
    this.timer = setInterval(() => void this.refrescarBadges(), 30_000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  protected async verNotificaciones(): Promise<void> {
    await this.api.post('/notificaciones/leidas', {}).catch(() => undefined);
    this.noLeidas.set(0);
    await this.router.navigateByUrl('/permisos');
  }

  private async refrescarBadges(): Promise<void> {
    try {
      const r = await this.api.get<{ bandeja: number; noLeidas: number }>(
        '/notificaciones/resumen',
      );
      this.bandeja.set(r.bandeja);
      this.noLeidas.set(r.noLeidas);
    } catch {
      // sin drama: se reintenta en el proximo tick
    }
  }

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

  protected abrirMenu(): void {
    this.menuHover.set(true);
  }

  protected cerrarMenu(): void {
    this.menuHover.set(false);
  }

  protected toggleMenu(): void {
    this.menuFijo.update((v) => !v);
    localStorage.setItem('gx-menu', this.menuFijo() ? 'abierto' : 'cerrado');
  }

  protected async cerrarSesion(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }
}
