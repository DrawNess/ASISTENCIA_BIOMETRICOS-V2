import { RouterLink } from '@angular/router';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { TagModule } from 'primeng/tag';
import { ApiService, type AreaDto, type EmpleadoDto } from '../../core/api.service';
import { AsignarHorario } from './asignar-horario';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-empleados',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    TableModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    CheckboxModule,
    TagModule,
    AsignarHorario,
  ],
  templateUrl: './empleados.html',
})
export class Empleados implements OnInit {
  private readonly api = inject(ApiService);
  /** El kardex (ADR-054) lo ve quien tiene su permiso. */
  readonly verKardex = inject(AuthService).tiene('kardex.ver');
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly areas = signal<AreaDto[]>([]);
  readonly cargando = signal(true);
  readonly modalAbierto = signal(false);
  readonly editando = signal<EmpleadoDto | null>(null);

  // Asignacion de horario (F3)
  readonly horarioVisible = signal(false);
  readonly horarioEmpId = signal<number | null>(null);
  readonly horarioEmpNombre = signal('');

  abrirHorario(emp: EmpleadoDto): void {
    this.horarioEmpId.set(emp.id);
    this.horarioEmpNombre.set(emp.nombre);
    this.horarioVisible.set(true);
  }

  readonly form = this.fb.nonNullable.group({
    nombre: '',
    areaId: null as number | null,
    activo: true,
    observaciones: '',
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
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

  abrirModal(emp: EmpleadoDto): void {
    this.editando.set(emp);
    this.form.setValue({
      nombre: emp.nombre,
      areaId: emp.area?.id ?? null,
      activo: emp.activo,
      observaciones: emp.observaciones ?? '',
    });
    this.modalAbierto.set(true);
  }

  async guardar(): Promise<void> {
    const emp = this.editando();
    if (!emp) return;
    const v = this.form.getRawValue();
    try {
      await this.api.patch(`/empleados/${emp.id}`, {
        nombre: v.nombre.trim(),
        areaId: v.areaId,
        activo: v.activo,
        observaciones: v.observaciones.trim() || null,
      });
      this.modalAbierto.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado', detail: emp.nombre });
      await this.cargar();
    } catch {
      this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo guardar' });
    }
  }
}
