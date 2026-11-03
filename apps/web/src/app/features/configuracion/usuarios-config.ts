import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { TagModule } from 'primeng/tag';
import { MessageModule } from 'primeng/message';
import { ROL_LABEL, ROLES, type Rol } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';

interface UsuarioDto {
  id: number;
  email: string;
  rol: Rol;
  nombreCompleto: string | null;
  empleadoId: number | null;
  /** La persona del ERP de una cuenta sin ficha (ADR-102). */
  erpEmpleado: string | null;
  canEditMarks: boolean;
  activo: boolean;
  ultimoLogin: string | null;
  empleado: { id: number; nombre: string; pin: string; sucursal: { codigo: string } } | null;
}
interface EmpleadoVinc {
  id: number;
  nombre: string;
  pin: string;
  sucursal: { codigo: string };
}

/** Una cuenta que saldria de "crear cuentas faltantes". */
interface CuentaPlan {
  empleadoId: number;
  nombre: string;
  sucursal: string;
  email: string;
  nombreCompleto: string;
}

@Component({
  selector: 'app-usuarios-config',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    FormsModule,
    TableModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    PasswordModule,
    SelectModule,
    CheckboxModule,
    TagModule,
    MessageModule,
  ],
  templateUrl: './usuarios-config.html',
})
export class UsuariosConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  readonly usuarios = signal<UsuarioDto[]>([]);
  readonly adminsActivos = signal(0);
  readonly empleados = signal<EmpleadoVinc[]>([]);
  /** Las personas del ERP sin ficha en la app, para unirlas a una cuenta sin ficha (ADR-102); vacio sin ERP. */
  readonly erpPersonas = signal<Array<{ id: string; nombre: string; cargo: string | null }>>([]);
  readonly cargando = signal(true);
  readonly modalAbierto = signal(false);
  readonly editando = signal<UsuarioDto | null>(null);
  readonly reseteando = signal<UsuarioDto | null>(null);
  readonly nuevaClave = signal('');

  // Buscador de la lista: cada palabra tiene que aparecer en el correo, el nombre, el rol o el empleado vinculado
  readonly busqueda = signal('');
  readonly filas = computed(() => {
    const palabras = normalizar(this.busqueda()).split(/\s+/).filter(Boolean);
    if (!palabras.length) return this.usuarios();
    return this.usuarios().filter((u) => {
      const texto = normalizar(
        [
          u.email,
          u.nombreCompleto,
          this.labelRol(u.rol),
          u.empleado?.nombre,
          u.empleado && `${u.empleado.sucursal.codigo}-${u.empleado.pin}`,
        ]
          .filter(Boolean)
          .join(' '),
      );
      return palabras.every((p) => texto.includes(p));
    });
  });
  readonly conteo = computed(() => {
    const total = this.usuarios().length;
    return this.busqueda().trim()
      ? `${this.filas().length} de ${total}`
      : `${total} ${total === 1 ? 'cuenta' : 'cuentas'}`;
  });

  // Crear cuentas para todos los empleados activos sin usuario (vista previa primero)
  readonly faltantesAbierto = signal(false);
  readonly dominio = signal('');
  readonly claveInicial = signal('');
  readonly plan = signal<CuentaPlan[] | null>(null);
  readonly creando = signal(false);

  readonly opcionesRol = ROLES.map((r) => ({ label: ROL_LABEL[r], value: r }));

  labelRol(rol: string): string {
    return ROL_LABEL[rol as Rol] ?? rol;
  }

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
    rol: ['trabajador' as Rol, Validators.required],
    nombreCompleto: '',
    empleadoId: null as number | null,
    erpEmpleado: null as string | null,
    canEditMarks: false,
    activo: true,
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [data, empleados] = await Promise.all([
        this.api.get<{ usuarios: UsuarioDto[]; adminsActivos: number }>('/usuarios'),
        this.api.get<EmpleadoVinc[]>('/usuarios/empleados-vinculables'),
      ]);
      this.usuarios.set(data.usuarios);
      this.adminsActivos.set(data.adminsActivos);
      this.empleados.set(empleados);
      // Sin ERP (o sin permiso para verlo) no se ofrece unir la cuenta: no es un error.
      try {
        const r = await this.api.get<{ erp: Array<{ id: string; nombre: string; cargo: string | null; estado: string; fichas: number }> }>(
          '/integraciones/erpnext/personas',
        );
        const unidas = new Set(data.usuarios.map((u) => u.erpEmpleado).filter(Boolean));
        this.erpPersonas.set(
          (r.erp ?? [])
            .filter((e) => e.estado === 'Active' && (e.fichas === 0 || unidas.has(e.id)))
            .map((e) => ({ id: e.id, nombre: nombrePropio(e.nombre), cargo: e.cargo })),
        );
      } catch {
        this.erpPersonas.set([]);
      }
    } finally {
      this.cargando.set(false);
    }
  }

  nuevo(): void {
    this.editando.set(null);
    this.form.reset({
      email: '',
      password: '',
      rol: 'trabajador',
      nombreCompleto: '',
      empleadoId: null,
      erpEmpleado: null,
      canEditMarks: false,
      activo: true,
    });
    this.form.controls.password.enable();
    this.form.controls.email.enable();
    this.modalAbierto.set(true);
  }

  editar(u: UsuarioDto): void {
    this.editando.set(u);
    this.form.reset({
      email: u.email,
      password: 'no-cambia',
      rol: u.rol,
      nombreCompleto: u.nombreCompleto ?? '',
      empleadoId: u.empleadoId,
      erpEmpleado: u.erpEmpleado,
      canEditMarks: u.canEditMarks,
      activo: u.activo,
    });
    this.form.controls.password.disable();
    this.form.controls.email.disable();
    this.modalAbierto.set(true);
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const editando = this.editando();
    try {
      if (editando) {
        await this.api.patch(`/usuarios/${editando.id}`, {
          rol: v.rol,
          nombreCompleto: v.nombreCompleto.trim() || null,
          empleadoId: v.empleadoId,
          // Con ficha, la persona del ERP la da su emparejamiento (ADR-102).
          ...(v.empleadoId ? {} : { erpEmpleado: v.erpEmpleado }),
          canEditMarks: v.canEditMarks,
          activo: v.activo,
        });
      } else {
        await this.api.post('/usuarios', {
          email: v.email.trim(),
          password: v.password,
          rol: v.rol,
          nombreCompleto: v.nombreCompleto.trim() || null,
          empleadoId: v.empleadoId,
          canEditMarks: v.canEditMarks,
        });
      }
      this.modalAbierto.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  /** Abre el dialogo con el dominio sugerido por el correo del admin actual. */
  abrirFaltantes(): void {
    const propio = this.usuarios().find((u) => u.rol === 'admin' && u.email.includes('@'))?.email;
    this.dominio.set(propio ? propio.split('@')[1]! : '');
    this.claveInicial.set('');
    this.plan.set(null);
    this.faltantesAbierto.set(true);
  }

  async previsualizarFaltantes(): Promise<void> {
    if (!this.dominio().trim() || this.claveInicial().length < 8) return;
    try {
      const r = await this.api.post<{ plan: CuentaPlan[] }>('/usuarios/crear-faltantes', {
        dominio: this.dominio().trim(),
        clave: this.claveInicial(),
        confirmar: false,
      });
      this.plan.set(r.plan);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  async crearFaltantes(): Promise<void> {
    const plan = this.plan();
    if (!plan || plan.length === 0) return;
    this.creando.set(true);
    try {
      const r = await this.api.post<{ creados: CuentaPlan[]; cambiosRol: Array<{ nombre: string; a: string }> }>(
        '/usuarios/crear-faltantes',
        { dominio: this.dominio().trim(), clave: this.claveInicial(), confirmar: true },
      );
      const jefes = r.cambiosRol.filter((c) => c.a === 'jefe_area').map((c) => c.nombre);
      this.toast.add({
        severity: 'success',
        summary: `${r.creados.length} cuentas creadas`,
        detail: jefes.length ? `Por el organigrama, pasan a Jefe de área: ${jefes.join(', ')}` : undefined,
        life: 8000,
      });
      this.faltantesAbierto.set(false);
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    } finally {
      this.creando.set(false);
    }
  }

  async resetear(): Promise<void> {
    const u = this.reseteando();
    if (!u || this.nuevaClave().length < 8) return;
    try {
      await this.api.post(`/usuarios/${u.id}/reset-password`, { password: this.nuevaClave() });
      this.reseteando.set(null);
      this.nuevaClave.set('');
      this.toast.add({ severity: 'success', summary: 'Contrasena restablecida', detail: u.email });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }
}

/** Sin tildes ni mayusculas, para que "perez" encuentre a "PÉREZ". */
function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}

/** "MONICA RUIZ CASTRO" -> "Monica Ruiz Castro": como vienen los nombres del ERP. */
function nombrePropio(texto: string): string {
  return texto === texto.toUpperCase() ? texto.toLowerCase().replace(/(^|\s)(\S)/g, (_, esp: string, l: string) => esp + l.toUpperCase()) : texto;
}
