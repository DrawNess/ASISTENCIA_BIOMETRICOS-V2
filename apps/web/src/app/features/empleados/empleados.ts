import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService, type EmpleadoDto } from '../../core/api.service';
import { Avatar } from '../../core/avatar';

type Filtro = 'activos' | 'inactivos' | 'todos';

interface SucursalResumen {
  codigo: string;
  nombre: string;
  color: string | null;
  total: number;
}

/**
 * Empleados como un directorio de personas (2026-10-20, ADR-079): tarjetas con la foto, el nombre,
 * el cargo, el área y la sucursal con su color, el ID biométrico, el equipo donde marca, el correo
 * y el estado. Tocar a alguien abre su página (la ficha de RR.HH., con sus vacaciones y lo del
 * equipo biométrico): nada se edita desde aquí.
 */
@Component({
  selector: 'app-empleados',
  imports: [FormsModule, Avatar],
  templateUrl: './empleados.html',
})
export class Empleados implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly cargando = signal(true);

  // ---- filtros: estado, sucursal y búsqueda ----
  readonly filtro = signal<Filtro>('activos');
  readonly sucursal = signal<string | null>(null);
  readonly busqueda = signal('');
  readonly filtros: { valor: Filtro; label: string }[] = [
    { valor: 'activos', label: 'Activos' },
    { valor: 'inactivos', label: 'Inactivos' },
    { valor: 'todos', label: 'Todos' },
  ];
  readonly cuentas = computed<Record<Filtro, number>>(() => {
    const todos = this.empleados();
    const activos = todos.filter((e) => e.activo).length;
    return { activos, inactivos: todos.length - activos, todos: todos.length };
  });
  private readonly porEstado = computed(() => {
    const f = this.filtro();
    return this.empleados().filter((e) => f === 'todos' || e.activo === (f === 'activos'));
  });
  /** Las sucursales con gente (según el estado elegido); el filtro se muestra solo si hay más de una. */
  readonly sucursales = computed<SucursalResumen[]>(() => {
    const m = new Map<string, SucursalResumen>();
    for (const e of this.porEstado()) {
      const s = m.get(e.sucursal.codigo) ?? { ...e.sucursal, nombre: bonito(e.sucursal.nombre), total: 0 };
      s.total++;
      m.set(e.sucursal.codigo, s);
    }
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  });
  readonly filas = computed(() => {
    const suc = this.sucursal();
    const q = normalizar(this.busqueda());
    return this.porEstado()
      .filter((e) => !suc || e.sucursal.codigo === suc)
      .filter(
        (e) =>
          !q ||
          normalizar(
            [
              e.nombre,
              e.cargo,
              e.area?.nombre,
              e.sucursal.codigo,
              e.sucursal.nombre,
              e.pin,
              e.dispositivoHabitual?.alias,
              e.emailCorporativo,
            ]
              .filter(Boolean)
              .join(' '),
          ).includes(q),
      )
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  });

  async ngOnInit(): Promise<void> {
    try {
      this.empleados.set(await this.api.get<EmpleadoDto[]>('/empleados', { inactivos: '1' }));
    } finally {
      this.cargando.set(false);
    }
  }

  /** La página de la persona: la ficha de RR.HH. con sus vacaciones y lo del equipo. */
  abrir(e: EmpleadoDto): void {
    void this.router.navigate(['/empleados', e.id, 'ficha']);
  }

  // ---- textos ----

  /** "JHAMMIL NESTOR" → "Jhammil Nestor"; "Alejandro.Larrea" (como lo manda el equipo) → "Alejandro Larrea". */
  nombreBonito(e: EmpleadoDto): string {
    return bonito(e.nombre);
  }

  /** "OFICINA_CENTRAL" → "Oficina Central". */
  sucursalDe(e: EmpleadoDto): string {
    return bonito(e.sucursal.nombre);
  }

  /** El alias del equipo como se lee ("La Paz-Illampu"), o su serie. */
  equipoDe(e: EmpleadoDto): string {
    const d = e.dispositivoHabitual;
    return d ? (d.alias ? bonito(d.alias) : d.sn) : 'Sin equipo habitual';
  }
}

/**
 * Lo que viene del equipo o de la configuración en mayúsculas y con puntos o guiones bajos
 * ("OFICINA_CENTRAL", "Alejandro.Larrea") se lee como nombre: "Oficina Central", "Alejandro Larrea".
 * Lo que ya viene con minúsculas se deja como está.
 */
function bonito(texto: string): string {
  return texto
    .replace(/[._]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((x) =>
      x
        .split('-')
        .map((y) => (y === y.toUpperCase() ? y.charAt(0) + y.slice(1).toLocaleLowerCase('es') : y))
        .join('-'),
    )
    .join(' ');
}

/** Sin tildes ni mayúsculas, para que "perez" encuentre a "PÉREZ". */
function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}
