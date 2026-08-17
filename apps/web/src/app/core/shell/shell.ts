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
  UsersIcon,
} from 'lucide-angular';
import { ToastModule } from 'primeng/toast';
import { ROL_LABEL, type Rol } from '@asistencia/shared';
import { AuthService } from '../auth.service';
import { ApiService } from '../api.service';
import { CambiarPassword } from '../cambiar-password/cambiar-password';

interface NavItem {
  label: string;
  ruta: string;
  icon: LucideIconData;
  /** roles que ven este item (doc 02 § 3) */
  roles: Rol[];
}

const TODOS: Rol[] = ['trabajador', 'jefe_area', 'rrhh', 'admin'];
const GESTION: Rol[] = ['rrhh', 'admin'];

const NAV_ITEMS: NavItem[] = [
  { label: 'Inicio', ruta: '/inicio', icon: HouseIcon, roles: TODOS },
  {
    label: 'Dashboard',
    ruta: '/dashboard',
    icon: LayoutDashboardIcon,
    roles: ['jefe_area', ...GESTION],
  },
  { label: 'Mi asistencia', ruta: '/mi-asistencia', icon: ClockIcon, roles: TODOS },
  { label: 'Permisos', ruta: '/permisos', icon: CalendarIcon, roles: TODOS },
  { label: 'Empleados', ruta: '/empleados', icon: UsersIcon, roles: GESTION },
  { label: 'Reportes', ruta: '/reportes', icon: FileTextIcon, roles: ['jefe_area', ...GESTION] },
  {
    label: 'Timesheet',
    ruta: '/timesheet',
    icon: CalendarDaysIcon,
    roles: ['jefe_area', ...GESTION],
  },
  { label: 'Equipos', ruta: '/equipos', icon: MonitorIcon, roles: ['admin'] },
  { label: 'Configuracion', ruta: '/configuracion', icon: SettingsIcon, roles: ['admin'] },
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
  private readonly router = inject(Router);
  private timer: ReturnType<typeof setInterval> | undefined;

  protected readonly MenuIcon = MenuIcon;
  protected readonly BellIcon = BellIcon;
  protected readonly LogOutIcon = LogOutIcon;
  protected readonly KeyIcon = KeyIcon;

  protected readonly menuColapsado = signal(false);
  protected readonly bandeja = signal(0);
  protected readonly noLeidas = signal(0);
  protected readonly cambiarClave = signal(false);

  async ngOnInit(): Promise<void> {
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

  protected readonly items = computed(() => {
    const rol = this.auth.rol();
    return rol ? NAV_ITEMS.filter((i) => i.roles.includes(rol)) : [];
  });

  protected readonly rolLabel = computed(() => {
    const rol = this.auth.rol();
    return rol ? ROL_LABEL[rol] : '';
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

  protected toggleMenu(): void {
    this.menuColapsado.update((v) => !v);
  }

  protected async cerrarSesion(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }
}
