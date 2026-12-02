import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { SelectModule } from 'primeng/select';
import { TooltipModule } from 'primeng/tooltip';
import { ROL_LABEL, type AjustesPermisos, type PermisoClave, type Rol } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';

interface PermisoDef {
  clave: PermisoClave;
  grupo: string;
  label: string;
  descripcion: string;
  fijo?: 'admin' | 'organigrama' | 'solo_admin';
}

interface UsuarioPanel {
  id: number;
  nombreCompleto: string | null;
  email: string;
  rol: Rol;
  canEditMarks: boolean;
  efectivos: PermisoClave[];
}

interface Panel {
  catalogo: PermisoDef[];
  roles: Rol[];
  porDefecto: Record<Rol, PermisoClave[]>;
  fijosAdmin: PermisoClave[];
  ajustes: AjustesPermisos;
  usuarios: UsuarioPanel[];
  /** El ERP define los permisos (ADR-119): esas claves se ven con lo que rige y no se editan acá. */
  erp?: { rige: boolean; claves: PermisoClave[]; donde: string };
}

type Herencia = 'hereda' | 'si' | 'no';

/**
 * Permisos por rol y por usuario (ADR-029). La matriz arranca con lo que
 * cada rol hace de fabrica; el admin marca o desmarca por rol, y abajo
 * pone excepciones por persona. Lo que decide el organigrama no se toca.
 */
@Component({
  selector: 'app-permisos-config',
  imports: [FormsModule, ButtonModule, CheckboxModule, SelectModule, TooltipModule],
  template: `
    <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <p class="text-gx-muted max-w-3xl text-sm">
        Que puede hacer cada rol. Viene marcado con lo que cada uno hace hoy. Lo que cambies aplica
        al instante, sin que nadie cierre sesion. Las celdas con un punto estan ajustadas respecto de
        fabrica. El admin no puede perder Usuarios, Configuracion ni esta pantalla. Aprobar a la
        gente a cargo lo decide el organigrama.
      </p>
      <div class="flex gap-2">
        <p-button label="Volver a fabrica" icon="pi pi-undo" [text]="true" [disabled]="!hayAjustes() || guardando()" (onClick)="volverAFabrica()" />
        <p-button label="Guardar" icon="pi pi-check" [disabled]="!cambiado() || guardando()" [loading]="guardando()" (onClick)="guardar()" />
      </div>
    </div>

    @if (cargando()) {
      <div class="text-gx-muted py-10 text-center text-sm">Cargando...</div>
    } @else if (panel(); as p) {
      @if (p.erp?.rige) {
        <div class="gx-card mb-4">
          <div class="text-sm font-semibold"><i aria-hidden="true" class="pi pi-lock mr-1.5 text-xs"></i>Los permisos de Personal, Equipo y Toda la empresa se definen en el ERP</div>
          <p class="text-gx-muted mt-1 text-sm">
            Se cambian en el ERP, en {{ p.erp?.donde }}, y la app los toma sola en unos minutos. Acá se ven de solo lectura, con lo que rige hoy. El grupo Sistema se sigue
            configurando en esta pantalla. «Marcar fuera de la oficina» por persona también se puede cambiar desde Afuera: queda guardado en el ERP y se ve igual en los dos
            lados. Si el ERP deja de definirlos, vuelve a regir lo que la app tenía guardado, y quien podía marcar afuera lo conserva.
          </p>
        </div>
      }
      <div class="gx-card p-0! overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="text-gx-navy bg-gx-active/40 border-gx-border-soft border-b text-xs uppercase">
              <th class="px-4 py-2 text-left">Permiso</th>
              @for (r of p.roles; track r) {
                <th class="px-3 py-2 text-center">{{ labelRol(r) }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (g of grupos(); track g.nombre) {
              <tr class="bg-gx-surface-soft border-gx-border-soft border-y">
                <td class="text-gx-muted px-4 py-1.5 text-[0.62rem] font-semibold tracking-wider uppercase" [attr.colspan]="p.roles.length + 1">{{ g.nombre }}</td>
              </tr>
              @for (d of g.items; track d.clave) {
                <tr class="border-gx-border-soft border-b last:border-0">
                  <td class="px-4 py-2">
                    <div class="font-medium">{{ d.label }}</div>
                    <div class="text-gx-muted text-xs">{{ d.descripcion }}</div>
                    @if (d.clave === 'marcas.editar') {
                      <div class="text-gx-muted mt-0.5 text-xs">RR.HH.: ademas, la casilla "edita marcas" de cada usuario lo habilita.</div>
                    }
                  </td>
                  @for (r of p.roles; track r) {
                    <td class="px-3 py-2 text-center">
                      <span class="relative inline-flex" [pTooltip]="motivoBloqueo(d, r)" tooltipPosition="top">
                        <p-checkbox
                          [binary]="true"
                          [ngModel]="valorRol(d.clave, r)"
                          (ngModelChange)="setRol(d.clave, r, $event)"
                          [disabled]="bloqueado(d, r)"
                          [inputId]="d.clave + '-' + r"
                        />
                        @if (ajustadoRol(d.clave, r)) {
                          <span class="bg-gx-warn absolute -top-1 -right-1 size-2 rounded-full" title="Ajustado respecto de fabrica"></span>
                        }
                      </span>
                    </td>
                  }
                </tr>
              }
            }
          </tbody>
        </table>
      </div>

      <!-- Hasta cuantos dias atras, para quien tiene «Pedir permisos de dias pasados» (2026-12-02) -->
      <div class="gx-card mt-4">
        <div class="text-gx-navy text-sm font-semibold">Permisos de días pasados</div>
        <p class="text-gx-muted mt-0.5 mb-3 max-w-3xl text-xs">
          Quien tiene «Pedir permisos de días pasados» puede pedir un permiso o una vacación de un día que ya pasó, hasta
          estos días hábiles atrás (los de su horario, sin feriados). Los demás piden desde hoy. RR.HH. registra por otra
          persona cualquier día.
        </p>
        <div class="flex flex-wrap items-center gap-3 text-sm">
          <label class="flex items-center gap-2">
            <input type="radio" name="pasados-modo" [checked]="!pasadosSinLimite()" (change)="pasadosSinLimite.set(false)" />
            Hasta
            <input
              type="number"
              min="1"
              max="60"
              class="border-gx-border-soft w-16 rounded-md border px-2 py-1 text-right"
              aria-label="Días hábiles atrás"
              [disabled]="pasadosSinLimite()"
              [ngModel]="pasadosDias()"
              (ngModelChange)="pasadosDias.set($event)"
            />
            días hábiles atrás
          </label>
          <label class="flex items-center gap-2">
            <input type="radio" name="pasados-modo" [checked]="pasadosSinLimite()" (change)="pasadosSinLimite.set(true)" />
            Sin límite
          </label>
          <p-button label="Guardar" size="small" [disabled]="!pasadosCambiado() || guardandoPasados()" [loading]="guardandoPasados()" (onClick)="guardarPasados()" />
        </div>
      </div>

      <!-- Excepciones por usuario -->
      <div class="gx-card mt-4">
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div class="text-gx-navy text-sm font-semibold">Excepciones por usuario</div>
            <div class="text-gx-muted text-xs">Para una persona puntual: suma o quita permisos sobre lo que le da su rol.</div>
          </div>
          <p-select
            appendTo="body"
            [options]="opcionesUsuarios()"
            optionLabel="etiqueta"
            optionValue="id"
            [filter]="true"
            filterBy="etiqueta"
            [showClear]="true"
            placeholder="Elegir una persona"
            [ngModel]="usuarioId()"
            (ngModelChange)="usuarioId.set($event)"
            styleClass="min-w-72"
          />
        </div>
        @if (usuarioElegido(); as u) {
          <div class="text-gx-muted mb-2 text-xs">
            <b class="text-gx-ink">{{ nombre(u) }}</b> · rol {{ labelRol(u.rol) }}.
            @if (excepcionesDe(u.id) > 0) {
              {{ excepcionesDe(u.id) }} {{ excepcionesDe(u.id) === 1 ? 'excepcion' : 'excepciones' }}.
              <button type="button" class="text-gx-primary ml-1 hover:underline" (click)="quitarExcepciones(u.id)">Quitar todas</button>
            }
          </div>
          <div class="grid gap-1 md:grid-cols-2">
            @for (d of p.catalogo; track d.clave) {
              <div class="border-gx-border-soft flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm" [class.opacity-50]="bloqueado(d, u.rol)">
                <span class="min-w-0 flex-1">
                  <span class="block truncate" [title]="d.descripcion">{{ d.label }}</span>
                  <span class="text-gx-muted text-[0.68rem]">por su rol: {{ valorRol(d.clave, u.rol) ? 'si' : 'no' }}</span>
                </span>
                <p-select
                  appendTo="body"
                  size="small"
                  [options]="opcionesHerencia"
                  optionLabel="label"
                  optionValue="value"
                  [ngModel]="valorUsuario(u.id, d.clave)"
                  (ngModelChange)="setUsuario(u.id, d.clave, $event)"
                  [disabled]="bloqueado(d, u.rol)"
                  styleClass="w-32"
                />
              </div>
            }
          </div>
        } @else if (usuariosConExcepciones().length > 0) {
          <div class="text-gx-muted text-xs">
            Con excepciones:
            @for (u of usuariosConExcepciones(); track u.id) {
              <button type="button" class="text-gx-primary hover:underline" (click)="usuarioId.set(u.id)">{{ nombre(u) }}</button>
              ({{ excepcionesDe(u.id) }}){{ $last ? '' : ', ' }}
            }
          </div>
        }
      </div>
    }
  `,
})
export class PermisosConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  readonly panel = signal<Panel | null>(null);
  readonly ajustes = signal<AjustesPermisos>({ roles: {}, usuarios: {} });
  private guardado = '';
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly usuarioId = signal<number | null>(null);
  readonly opcionesHerencia: Array<{ value: Herencia; label: string }> = [
    { value: 'hereda', label: 'Como su rol' },
    { value: 'si', label: 'Si' },
    { value: 'no', label: 'No' },
  ];

  readonly cambiado = computed(() => JSON.stringify(this.ajustes()) !== this.guardado);
  /** Hay algo ajustado que se pueda volver a fabrica desde acá (lo del ERP no cuenta). */
  readonly hayAjustes = computed(() => {
    const a = this.ajustes();
    const propias = (mapa: Record<string, Partial<Record<PermisoClave, boolean>> | undefined>) =>
      Object.values(mapa).some((m) => Object.keys(m ?? {}).some((c) => !this.delErp(c as PermisoClave)));
    return propias(a.roles) || propias(a.usuarios);
  });

  readonly grupos = computed(() => {
    const cat = this.panel()?.catalogo ?? [];
    const nombres = [...new Set(cat.map((d) => d.grupo))];
    return nombres.map((nombre) => ({ nombre, items: cat.filter((d) => d.grupo === nombre) }));
  });

  readonly opcionesUsuarios = computed(() =>
    (this.panel()?.usuarios ?? []).map((u) => ({ id: u.id, etiqueta: `${this.nombre(u)} · ${this.labelRol(u.rol)}` })),
  );
  readonly usuarioElegido = computed(() => this.panel()?.usuarios.find((u) => u.id === this.usuarioId()) ?? null);
  readonly usuariosConExcepciones = computed(() => {
    const ids = Object.keys(this.ajustes().usuarios);
    return (this.panel()?.usuarios ?? []).filter((u) => ids.includes(String(u.id)));
  });

  labelRol(r: Rol): string {
    return ROL_LABEL[r] ?? r;
  }

  nombre(u: { nombreCompleto: string | null; email: string }): string {
    return u.nombreCompleto?.trim() || u.email;
  }

  async ngOnInit(): Promise<void> {
    await Promise.all([this.cargar(), this.cargarPasados()]);
  }

  // ---- hasta cuantos dias atras se piden los permisos de dias pasados (2026-12-02) ----
  readonly pasadosDias = signal<number>(5);
  readonly pasadosSinLimite = signal(false);
  readonly guardandoPasados = signal(false);
  private pasadosGuardado: number | null = 5;
  readonly pasadosCambiado = computed(() => (this.pasadosSinLimite() ? null : Number(this.pasadosDias())) !== this.pasadosGuardado);

  private async cargarPasados(): Promise<void> {
    try {
      const r = await this.api.get<{ dias: number | null }>('/permisos/pasados');
      this.pasadosGuardado = r.dias;
      this.pasadosSinLimite.set(r.dias === null);
      if (r.dias !== null) this.pasadosDias.set(r.dias);
    } catch {
      /* sin la regla se ve la de fabrica */
    }
  }

  async guardarPasados(): Promise<void> {
    const dias = this.pasadosSinLimite() ? null : Math.round(Number(this.pasadosDias()));
    if (dias !== null && !(dias >= 1 && dias <= 60)) {
      this.toast.add({ severity: 'warn', summary: 'Elige de 1 a 60 días' });
      return;
    }
    this.guardandoPasados.set(true);
    try {
      const r = await this.api.put<{ dias: number | null }>('/permisos/pasados', { dias });
      this.pasadosGuardado = r.dias;
      this.pasadosSinLimite.set(r.dias === null);
      if (r.dias !== null) this.pasadosDias.set(r.dias);
      this.toast.add({ severity: 'success', summary: r.dias === null ? 'Días pasados sin límite' : `Días pasados: hasta ${r.dias} días hábiles atrás` });
    } catch (e) {
      const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: detalle });
    } finally {
      this.guardandoPasados.set(false);
    }
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const p = await this.api.get<Panel>('/config/permisos');
      this.panel.set(p);
      this.ajustes.set(p.ajustes);
      this.guardado = JSON.stringify(p.ajustes);
    } finally {
      this.cargando.set(false);
    }
  }

  // ---------- por rol ----------

  private fabrica(clave: PermisoClave, rol: Rol): boolean {
    return this.panel()?.porDefecto[rol]?.includes(clave) ?? false;
  }

  valorRol(clave: PermisoClave, rol: Rol): boolean {
    return this.ajustes().roles[rol]?.[clave] ?? this.fabrica(clave, rol);
  }

  ajustadoRol(clave: PermisoClave, rol: Rol): boolean {
    return this.ajustes().roles[rol]?.[clave] !== undefined;
  }

  /** Ese permiso lo define el ERP (ADR-119). */
  delErp(clave: PermisoClave): boolean {
    return this.panel()?.erp?.claves.includes(clave) ?? false;
  }

  bloqueado(d: PermisoDef, rol: Rol): boolean {
    return this.delErp(d.clave) || d.fijo === 'organigrama' || d.fijo === 'solo_admin' || (d.fijo === 'admin' && rol === 'admin');
  }

  motivoBloqueo(d: PermisoDef, rol: Rol): string {
    if (this.delErp(d.clave)) return 'Se define en el ERP';
    if (d.fijo === 'organigrama') return 'Lo decide el organigrama: quien tiene gente a cargo';
    if (d.fijo === 'admin' && rol === 'admin') return 'El admin no puede quedarse sin esto';
    if (d.fijo === 'solo_admin') return 'Solo el admin: no se puede dar a nadie mas';
    return '';
  }

  setRol(clave: PermisoClave, rol: Rol, valor: boolean): void {
    this.ajustes.update((a) => {
      const roles = { ...a.roles, [rol]: { ...(a.roles[rol] ?? {}) } };
      const r = roles[rol]!;
      if (valor === this.fabrica(clave, rol)) delete r[clave];
      else r[clave] = valor;
      if (Object.keys(r).length === 0) delete roles[rol];
      return { ...a, roles };
    });
  }

  /** Vuelve a fabrica lo que se edita acá; lo que define el ERP queda como vino. */
  volverAFabrica(): void {
    const soloDelErp = (m: Partial<Record<PermisoClave, boolean>> | undefined) =>
      Object.fromEntries(Object.entries(m ?? {}).filter(([c]) => this.delErp(c as PermisoClave)));
    const limpiar = <K extends string>(mapa: Partial<Record<K, Partial<Record<PermisoClave, boolean>>>>) =>
      Object.fromEntries(
        Object.entries(mapa)
          .map(([k, m]) => [k, soloDelErp(m as Partial<Record<PermisoClave, boolean>>)] as const)
          .filter(([, m]) => Object.keys(m).length > 0),
      );
    const a = this.ajustes();
    this.ajustes.set({ roles: limpiar(a.roles), usuarios: limpiar(a.usuarios) } as AjustesPermisos);
  }

  // ---------- por usuario ----------

  valorUsuario(id: number, clave: PermisoClave): Herencia {
    const v = this.ajustes().usuarios[String(id)]?.[clave];
    return v === undefined ? 'hereda' : v ? 'si' : 'no';
  }

  setUsuario(id: number, clave: PermisoClave, valor: Herencia): void {
    this.ajustes.update((a) => {
      const usuarios: AjustesPermisos['usuarios'] = { ...a.usuarios, [String(id)]: { ...(a.usuarios[String(id)] ?? {}) } };
      const u = usuarios[String(id)]!;
      if (valor === 'hereda') delete u[clave];
      else u[clave] = valor === 'si';
      if (Object.keys(u).length === 0) delete usuarios[String(id)];
      return { ...a, usuarios };
    });
  }

  excepcionesDe(id: number): number {
    return Object.keys(this.ajustes().usuarios[String(id)] ?? {}).length;
  }

  quitarExcepciones(id: number): void {
    this.ajustes.update((a) => {
      const usuarios: AjustesPermisos['usuarios'] = { ...a.usuarios };
      // Las que define el ERP no se quitan desde acá.
      const quedan = Object.fromEntries(Object.entries(usuarios[String(id)] ?? {}).filter(([c]) => this.delErp(c as PermisoClave)));
      if (Object.keys(quedan).length > 0) usuarios[String(id)] = quedan;
      else delete usuarios[String(id)];
      return { ...a, usuarios };
    });
  }

  async guardar(): Promise<void> {
    this.guardando.set(true);
    try {
      await this.api.put('/config/permisos', this.ajustes());
      this.toast.add({ severity: 'success', summary: 'Permisos guardados', detail: 'Aplican al instante para todos.' });
      await this.cargar();
      // El propio menu del admin puede cambiar.
      await this.auth.cargarSesion();
    } catch (e) {
      const m = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: m ?? 'Algo salio mal' });
    } finally {
      this.guardando.set(false);
    }
  }
}
