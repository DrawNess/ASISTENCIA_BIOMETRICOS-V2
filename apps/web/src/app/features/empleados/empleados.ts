import { Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { ApiService, type AreaDto, type EmpleadoDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Avatar } from '../../core/avatar';
import { AjusteVacacion } from '../vacaciones/ajuste-vacacion';
import {
  TIPO_AJUSTE_LABEL,
  dias,
  fechaCorta,
  textoAlerta,
  type AjusteDto,
  type DetalleVacacionDto,
} from '../vacaciones/vacaciones-modelo';
import { AsignarHorario } from './asignar-horario';

type Filtro = 'activos' | 'inactivos' | 'todos';

/** Lo que la ficha le agrega al detalle: cuándo ingresó, el contrato, el contacto y a quién reporta. */
interface FichaResumen {
  ficha: {
    fechaIngreso?: string | null;
    tipoContrato?: string | null;
    telefono?: string | null;
    emailCorporativo?: string | null;
    emailPersonal?: string | null;
  } | null;
  jefeDirecto: { nombres: string; via: string } | null;
  aprueba?: { nombres: string; via: string } | null;
  /** Con el ERP prendido: a quién corresponde y qué campos manda el ERP (no se corrigen aquí). */
  erp?: { empleado: string; camposBloqueados: string[] } | null;
}

interface SucursalResumen {
  codigo: string;
  nombre: string;
  color: string | null;
  total: number;
}

/**
 * Empleados como un directorio de personas (2026-10-20, ADR-079): la foto, el nombre, área · cargo ·
 * sucursal y el correo, como el directorio de Bizneo. Tocar a alguien abre su detalle y desde ahí
 * se edita lo que manda el equipo (nombre, área, estado, observaciones), se arreglan sus datos de
 * vacaciones (fecha de ingreso, días registrados sin fecha), se le asigna horario y se va a la
 * ficha o al kardex.
 */
@Component({
  selector: 'app-empleados',
  imports: [
    RouterLink,
    FormsModule,
    ReactiveFormsModule,
    DialogModule,
    ConfirmDialogModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    CheckboxModule,
    Avatar,
    AsignarHorario,
    AjusteVacacion,
  ],
  providers: [ConfirmationService],
  templateUrl: './empleados.html',
})
export class Empleados implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);
  private readonly fb = inject(FormBuilder);
  /** El kardex (ADR-054) lo ve quien tiene su permiso. */
  readonly verKardex = this.auth.tiene('kardex.ver');
  /** Las vacaciones de la gente (saldo, registros sin fecha) las arregla quien las gestiona (ADR-060). */
  readonly puedeVacaciones = this.auth.tiene('vacaciones.gestionar');
  /** La fecha de ingreso vive en la ficha: la corrige quien gestiona fichas. */
  readonly puedeFicha = this.auth.tiene('fichas.gestionar');

  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly areas = signal<AreaDto[]>([]);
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

  // ---- el detalle de una persona ----
  readonly detalle = signal<EmpleadoDto | null>(null);
  readonly ficha = signal<FichaResumen | null>(null);
  readonly fichaCargando = signal(false);
  readonly editando = signal(false);
  readonly guardando = signal(false);
  readonly form = this.fb.nonNullable.group({
    nombre: '',
    areaId: null as number | null,
    activo: true,
    observaciones: '',
  });

  // ---- sus vacaciones (ADR-060): el saldo, la fecha de ingreso y lo registrado sin fecha ----
  readonly vac = signal<DetalleVacacionDto | null>(null);
  readonly vacCargando = signal(false);
  readonly ingresoEditando = signal(false);
  readonly ingresoNuevo = signal('');
  readonly ingresoGuardando = signal(false);
  /** Con el ERP prendido la fecha de ingreso viene de allá: aquí solo se mira. */
  readonly ingresoBloqueado = computed(() => this.ficha()?.erp?.camposBloqueados?.includes('fechaIngreso') ?? false);
  private readonly ajuste = viewChild(AjusteVacacion);
  readonly dias = dias;
  readonly fechaCorta = fechaCorta;
  readonly textoAlerta = textoAlerta;
  readonly tipoAjuste = TIPO_AJUSTE_LABEL;

  // ---- asignación de horario (F3) ----
  readonly horarioVisible = signal(false);
  readonly horarioEmpId = signal<number | null>(null);
  readonly horarioEmpNombre = signal('');

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(silencioso = false): Promise<void> {
    if (!silencioso) this.cargando.set(true);
    try {
      const [empleados, areas] = await Promise.all([
        this.api.get<EmpleadoDto[]>('/empleados', { inactivos: '1' }),
        this.api.get<AreaDto[]>('/areas'),
      ]);
      this.empleados.set(empleados);
      this.areas.set(areas);
    } finally {
      this.cargando.set(false);
    }
  }

  abrir(e: EmpleadoDto): void {
    this.detalle.set(e);
    this.editando.set(false);
    this.ingresoEditando.set(false);
    this.ficha.set(null);
    this.vac.set(null);
    void this.cargarFicha(e.id);
    void this.cargarVacaciones(e.id);
  }

  /** La ficha trae lo que el equipo no sabe: ingreso, contrato, contacto, a quién reporta. */
  private async cargarFicha(id: number): Promise<void> {
    this.fichaCargando.set(true);
    try {
      const r = await this.api.get<FichaResumen>(`/empleados/${id}/ficha`);
      if (this.detalle()?.id === id) this.ficha.set(r);
    } catch {
      // Sin ficha (o sin permiso para verla): el detalle muestra lo que manda el equipo
    } finally {
      if (this.detalle()?.id === id) this.fichaCargando.set(false);
    }
  }

  private async cargarVacaciones(id: number): Promise<void> {
    if (!this.puedeVacaciones) return;
    this.vacCargando.set(true);
    try {
      const r = await this.api.get<DetalleVacacionDto>(`/vacaciones/${id}`);
      if (this.detalle()?.id === id) this.vac.set(r);
    } catch {
      // Sin permiso o sin datos: el bloque dice que no se pudo
    } finally {
      if (this.detalle()?.id === id) this.vacCargando.set(false);
    }
  }

  cerrar(): void {
    this.detalle.set(null);
    this.editando.set(false);
    this.ingresoEditando.set(false);
  }

  abrirHorario(e: EmpleadoDto): void {
    this.horarioEmpId.set(e.id);
    this.horarioEmpNombre.set(this.nombreBonito(e));
    this.horarioVisible.set(true);
  }

  empezarEdicion(): void {
    const e = this.detalle();
    if (!e) return;
    this.form.setValue({
      nombre: e.nombre,
      areaId: e.area?.id ?? null,
      activo: e.activo,
      observaciones: e.observaciones ?? '',
    });
    this.editando.set(true);
  }

  async guardar(): Promise<void> {
    const e = this.detalle();
    if (!e || this.guardando()) return;
    const v = this.form.getRawValue();
    this.guardando.set(true);
    try {
      await this.api.patch(`/empleados/${e.id}`, {
        nombre: v.nombre.trim(),
        areaId: v.areaId,
        activo: v.activo,
        observaciones: v.observaciones.trim() || null,
      });
      await this.cargar(true);
      this.detalle.set(this.empleados().find((x) => x.id === e.id) ?? null);
      this.editando.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado', detail: this.nombreBonito(e) });
    } catch {
      this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo guardar' });
    } finally {
      this.guardando.set(false);
    }
  }

  // ---- vacaciones ----

  corregirIngreso(): void {
    this.ingresoNuevo.set((this.ficha()?.ficha?.fechaIngreso ?? '').slice(0, 10));
    this.ingresoEditando.set(true);
  }

  /** Guarda solo la fecha de ingreso en la ficha (la API deja el resto como está) y recalcula el saldo. */
  async guardarIngreso(): Promise<void> {
    const e = this.detalle();
    if (!e || this.ingresoGuardando()) return;
    this.ingresoGuardando.set(true);
    try {
      await this.api.put(`/empleados/${e.id}/ficha`, { fechaIngreso: this.ingresoNuevo() || null });
      this.ingresoEditando.set(false);
      this.toast.add({ severity: 'success', summary: 'Fecha de ingreso guardada', detail: 'El saldo de vacaciones se recalculó.' });
      await Promise.all([this.cargarFicha(e.id), this.cargarVacaciones(e.id)]);
    } catch (err) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: mensajeDe(err) });
    } finally {
      this.ingresoGuardando.set(false);
    }
  }

  abrirAjuste(): void {
    this.ajuste()?.abrir(null);
  }

  async recargarVacaciones(): Promise<void> {
    const e = this.detalle();
    if (e) await this.cargarVacaciones(e.id);
  }

  /** Deshace un registro sin fecha equivocado; queda en auditoría igual. */
  deshacerAjuste(a: AjusteDto): void {
    this.confirmar.confirm({
      header: 'Deshacer este registro',
      message: `Se quita "${a.motivo}" (${a.dias > 0 ? '+' : ''}${dias(a.dias)} días). El saldo se recalcula solo.`,
      icon: 'pi pi-undo',
      acceptLabel: 'Deshacer',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: () => void this.eliminarAjuste(a.id),
    });
  }

  private async eliminarAjuste(id: number): Promise<void> {
    try {
      await this.api.del(`/vacaciones/ajustes/${id}`);
      this.toast.add({ severity: 'success', summary: 'Registro deshecho' });
      await this.recargarVacaciones();
    } catch (err) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: mensajeDe(err, 'No se pudo deshacer') });
    }
  }

  /** Lo gozado: con fechas (permisos) y sin fechas (crónica laboral). */
  gozados(v: DetalleVacacionDto): number {
    return v.resumen.tomados + v.resumen.tomadosPrevios;
  }

  // ---- textos ----

  /** "JHAMMIL NESTOR" → "Jhammil Nestor"; "Alejandro.Larrea" (como lo manda el equipo) → "Alejandro Larrea". */
  nombreBonito(e: EmpleadoDto): string {
    return bonito(e.nombre);
  }

  /** La línea de la tarjeta, como Bizneo: "Comercial · Cajero · Oficina Central". */
  lineaDe(e: EmpleadoDto): string {
    return [e.area?.nombre, e.cargo, this.sucursalDe(e)].filter(Boolean).join(' · ');
  }

  /** "Cajero · Comercial · Oficina Central". */
  subtituloDe(e: EmpleadoDto): string {
    return [e.cargo, e.area?.nombre, this.sucursalDe(e)].filter(Boolean).join(' · ');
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

  /** "12 de marzo de 2024". */
  fechaLarga(iso: string): string {
    const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  /** "12 mar 2024". */
  fechaCortaMes(iso: string): string {
    const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');
  }

  /** "1 año y 10 meses", "8 meses", "12 días". */
  antiguedad(iso: string): string {
    const desde = new Date(`${iso.slice(0, 10)}T12:00:00`);
    const hoy = new Date();
    let meses = (hoy.getFullYear() - desde.getFullYear()) * 12 + (hoy.getMonth() - desde.getMonth());
    if (hoy.getDate() < desde.getDate()) meses--;
    if (meses <= 0) {
      const dias = Math.max(0, Math.floor((hoy.getTime() - desde.getTime()) / 86_400_000));
      return `${dias} ${dias === 1 ? 'día' : 'días'}`;
    }
    const anios = Math.floor(meses / 12);
    const resto = meses % 12;
    const partes = [];
    if (anios > 0) partes.push(`${anios} ${anios === 1 ? 'año' : 'años'}`);
    if (resto > 0) partes.push(`${resto} ${resto === 1 ? 'mes' : 'meses'}`);
    return partes.join(' y ');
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

function mensajeDe(e: unknown, porDefecto = 'Algo salió mal'): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : porDefecto;
}
