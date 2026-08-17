import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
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

@Component({
  selector: 'app-usuarios-config',
  imports: [
    DatePipe,
    ReactiveFormsModule,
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
  readonly cargando = signal(true);
  readonly modalAbierto = signal(false);
  readonly editando = signal<UsuarioDto | null>(null);
  readonly reseteando = signal<UsuarioDto | null>(null);
  readonly nuevaClave = signal('');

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

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
