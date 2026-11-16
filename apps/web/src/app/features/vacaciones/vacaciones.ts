import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { AuthService } from '../../core/auth.service';
import { ApiService, type SucursalDto } from '../../core/api.service';
import { AusenciasNav } from '../permisos/ausencias-nav';
import { ImportarPersonal } from './importar-personal';
import { VacacionResumen } from './vacacion-resumen';
import {
  dias,
  fechaCorta,
  iniciales,
  severidadAlerta,
  textoAlerta,
  textoAntiguedad,
  type ConfigVacacionesDto,
  type FilaTableroDto,
  type MisVacacionesDto,
  type TableroDto,
  type VacacionesDto,
} from './vacaciones-modelo';

type OrdenCol = 'nombre' | 'ingreso' | 'saldo' | 'acumuladas';

/**
 * Vacaciones (ADR-060, con el diseño de Permisos). Para RRHH/admin es el
 * tablero: una fila por persona con su saldo y alertas, mas las vacaciones
 * colectivas, la importacion de datos y las reglas. Para el resto es "mis
 * vacaciones": su kardex gestion por gestion y el boton para pedir.
 */
@Component({
  selector: 'app-vacaciones',
  imports: [
    RouterLink,
    FormsModule,
    ButtonModule,
    DialogModule,
    InputTextModule,
    SelectModule,
    CheckboxModule,
    AusenciasNav,
    ImportarPersonal,
    VacacionResumen,
  ],
  templateUrl: './vacaciones.html',
})
export class Vacaciones implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  readonly esGestor = computed(() => this.auth.tiene('vacaciones.gestionar'));
  readonly esAdmin = computed(() => this.auth.tiene('vacaciones.reglas'));

  readonly cargando = signal(true);

  // ---- tablero (RRHH) ----
  readonly tablero = signal<TableroDto | null>(null);
  readonly sucursales = signal<SucursalDto[]>([]);
  readonly sucursalId = signal<number | null>(null);
  readonly busqueda = signal('');
  readonly soloAlertas = signal(false);
  readonly orden = signal<OrdenCol>('acumuladas');
  readonly ordenDesc = signal(true);
  readonly importarVisible = signal(false);
  private timer: ReturnType<typeof setTimeout> | null = null;

  // ---- reglas (admin) ----
  readonly reglasVisible = signal(false);
  /** Las reglas vienen del ERP (ADR-117): el diálogo es de solo lectura. */
  readonly reglasDelErp = signal(false);
  readonly reglas = signal<ConfigVacacionesDto | null>(null);
  readonly guardandoReglas = signal(false);
  readonly opcionesDiasHabiles = [
    { label: 'Segun el horario de cada persona (recomendado)', value: 'horario' },
    { label: 'Lunes a viernes para todos', value: 'lunes_viernes' },
  ];

  // ---- mis vacaciones (trabajador) ----
  readonly mias = signal<VacacionesDto | null>(null);
  readonly sinEmpleado = signal(false);
  /** Sin `vacaciones.ver` (ADR-110): RR.HH. no muestra las vacaciones en su cuenta. */
  readonly oculto = signal(false);

  readonly dias = dias;
  readonly fechaCorta = fechaCorta;
  readonly iniciales = iniciales;
  readonly Math = Math;
  readonly textoAlerta = textoAlerta;
  readonly severidadAlerta = severidadAlerta;
  readonly textoAntiguedad = textoAntiguedad;

  /** Las duodecimas de todos: no estan activas, van aparte del saldo (ADR-106). */
  readonly totalDuodecimas = computed(() =>
    Math.round((this.tablero()?.filas ?? []).reduce((s, f) => s + f.proporcionalEnCurso, 0) * 100) / 100,
  );
  readonly totalPrestados = computed(() =>
    Math.round((this.tablero()?.filas ?? []).reduce((s, f) => s + f.adelanto, 0) * 100) / 100,
  );

  pill(a: Parameters<typeof severidadAlerta>[0]): string {
    const s = severidadAlerta(a);
    return s === 'danger' ? 'vc-pill-rojo' : s === 'warn' ? 'vc-pill-amarillo' : 'vc-pill-gris';
  }

  readonly filas = computed(() => {
    const t = this.tablero();
    if (!t) return [];
    let lista = t.filas;
    if (this.soloAlertas()) {
      lista = lista.filter((f) => f.alertas.some((a) => a !== 'primer_anio'));
    }
    const col = this.orden();
    const signo = this.ordenDesc() ? -1 : 1;
    return [...lista].sort((a, b) => {
      const va = valor(a, col);
      const vb = valor(b, col);
      return signo * (va > vb ? 1 : va < vb ? -1 : 0) || a.nombre.localeCompare(b.nombre);
    });
  });

  async ngOnInit(): Promise<void> {
    try {
      if (this.esGestor()) {
        this.sucursales.set(await this.api.get<SucursalDto[]>('/sucursales'));
        await this.cargarTablero();
      } else {
        await this.cargarMias();
      }
    } finally {
      this.cargando.set(false);
    }
  }

  async cargarTablero(): Promise<void> {
    const params: Record<string, string | number> = {};
    if (this.sucursalId()) params['sucursalId'] = this.sucursalId() as number;
    if (this.busqueda().trim()) params['q'] = this.busqueda().trim();
    this.tablero.set(await this.api.get<TableroDto>('/vacaciones', params));
  }

  async cargarMias(): Promise<void> {
    const r = await this.api.get<MisVacacionesDto>('/vacaciones/mias');
    if (!r.vinculado) {
      if (r.visible === false) this.oculto.set(true);
      else this.sinEmpleado.set(true);
      return;
    }
    this.mias.set(r);
  }

  elegirSucursal(id: number | null): void {
    this.sucursalId.set(id);
    void this.cargarTablero();
  }

  escribirBusqueda(texto: string): void {
    this.busqueda.set(texto);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.cargarTablero(), 350);
  }

  ordenarPor(col: OrdenCol): void {
    if (this.orden() === col) this.ordenDesc.update((v) => !v);
    else {
      this.orden.set(col);
      this.ordenDesc.set(col !== 'nombre');
    }
  }

  flecha(col: OrdenCol): string {
    if (this.orden() !== col) return '';
    return this.ordenDesc() ? '▼' : '▲';
  }

  /** Alertas que vale la pena mostrar en la tabla (el primer anio no es un problema). */
  alertasVisibles(f: FilaTableroDto) {
    return f.alertas.filter((a) => a !== 'primer_anio');
  }

  async abrirReglas(): Promise<void> {
    const { delErp, sinAplicar: _sinAplicar, ...reglas } = await this.api.get<ConfigVacacionesDto & { delErp?: boolean; sinAplicar?: unknown }>('/vacaciones/config');
    this.reglasDelErp.set(delErp === true);
    this.reglas.set(reglas);
    this.reglasVisible.set(true);
  }

  setRegla<K extends keyof ConfigVacacionesDto>(clave: K, valor: ConfigVacacionesDto[K]): void {
    this.reglas.update((r) => (r ? { ...r, [clave]: valor } : r));
  }

  async guardarReglas(): Promise<void> {
    const r = this.reglas();
    if (!r) return;
    this.guardandoReglas.set(true);
    try {
      await this.api.put('/vacaciones/config', r);
      this.toast.add({ severity: 'success', summary: 'Reglas guardadas' });
      this.reglasVisible.set(false);
      await this.cargarTablero();
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg ?? 'No se pudo guardar' });
    } finally {
      this.guardandoReglas.set(false);
    }
  }
}

function valor(f: FilaTableroDto, col: OrdenCol): string | number {
  switch (col) {
    case 'ingreso':
      return f.fechaIngreso ?? '9999';
    case 'saldo':
      return f.saldo;
    case 'acumuladas':
      // Primero lo que RRHH tiene que mirar: acumulacion, luego saldo.
      return f.gestionesSinTomar * 1000 + f.saldo;
    default:
      return f.nombre.toLowerCase();
  }
}
