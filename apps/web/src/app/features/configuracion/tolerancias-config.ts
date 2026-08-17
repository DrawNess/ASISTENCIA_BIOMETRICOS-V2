import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { InputNumberModule } from 'primeng/inputnumber';
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { ApiService, type EmpleadoDto, type SucursalDto } from '../../core/api.service';

interface ToleranciaDto {
  id: number;
  ambito: 'empresa' | 'sucursal' | 'empleado';
  sucursalId: number | null;
  empleadoId: number | null;
  vigenteDesde: string | null;
  vigenteHasta: string | null;
  entradaMin: number;
  almuerzoMin: number;
  ventanaEntradaMin: number;
  ventanaAlmuerzoMin: number;
  ventanaSalidaMin: number;
  sucursal: { codigo: string; nombre: string } | null;
  empleado: { nombre: string; pin: string } | null;
}

const AMBITOS = [
  { label: 'Toda la empresa', value: 'empresa' },
  { label: 'Una sucursal', value: 'sucursal' },
  { label: 'Un empleado', value: 'empleado' },
];

@Component({
  selector: 'app-tolerancias-config',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    TableModule,
    DialogModule,
    ButtonModule,
    SelectModule,
    InputNumberModule,
    DatePickerModule,
    TagModule,
  ],
  templateUrl: './tolerancias-config.html',
})
export class ToleranciasConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  readonly reglas = signal<ToleranciaDto[]>([]);
  readonly sucursales = signal<SucursalDto[]>([]);
  readonly empleados = signal<EmpleadoDto[]>([]);
  readonly cargando = signal(true);
  readonly modal = signal(false);
  readonly editando = signal<ToleranciaDto | null>(null);
  readonly ambitos = AMBITOS;

  readonly form = this.fb.nonNullable.group({
    ambito: ['empresa' as ToleranciaDto['ambito'], Validators.required],
    sucursalId: null as number | null,
    empleadoId: null as number | null,
    rango: [[] as Date[]],
    entradaMin: [5, Validators.required],
    almuerzoMin: [0, Validators.required],
    ventanaEntradaMin: [180, Validators.required],
    ventanaAlmuerzoMin: [90, Validators.required],
    ventanaSalidaMin: [180, Validators.required],
  });

  async ngOnInit(): Promise<void> {
    const [sucursales, empleados] = await Promise.all([
      this.api.get<SucursalDto[]>('/sucursales'),
      this.api.get<EmpleadoDto[]>('/empleados'),
    ]);
    this.sucursales.set(sucursales);
    this.empleados.set(empleados);
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.reglas.set(await this.api.get<ToleranciaDto[]>('/config/tolerancias'));
    } finally {
      this.cargando.set(false);
    }
  }

  destino(r: ToleranciaDto): string {
    if (r.ambito === 'sucursal') return r.sucursal ? `Sucursal ${r.sucursal.codigo}` : 'Sucursal';
    if (r.ambito === 'empleado') return r.empleado ? r.empleado.nombre : 'Empleado';
    return 'Toda la empresa';
  }

  vigencia(r: ToleranciaDto): string {
    if (!r.vigenteDesde && !r.vigenteHasta) return 'Permanente';
    return `${(r.vigenteDesde ?? '').slice(0, 10)} a ${(r.vigenteHasta ?? '').slice(0, 10)}`;
  }

  nuevo(): void {
    this.editando.set(null);
    this.form.reset({
      ambito: 'empresa',
      sucursalId: null,
      empleadoId: null,
      rango: [],
      entradaMin: 5,
      almuerzoMin: 0,
      ventanaEntradaMin: 180,
      ventanaAlmuerzoMin: 90,
      ventanaSalidaMin: 180,
    });
    this.modal.set(true);
  }

  editar(r: ToleranciaDto): void {
    this.editando.set(r);
    this.form.reset({
      ambito: r.ambito,
      sucursalId: r.sucursalId,
      empleadoId: r.empleadoId,
      rango: r.vigenteDesde
        ? [new Date(r.vigenteDesde), new Date(r.vigenteHasta ?? r.vigenteDesde)]
        : [],
      entradaMin: r.entradaMin,
      almuerzoMin: r.almuerzoMin,
      ventanaEntradaMin: r.ventanaEntradaMin,
      ventanaAlmuerzoMin: r.ventanaAlmuerzoMin,
      ventanaSalidaMin: r.ventanaSalidaMin,
    });
    this.modal.set(true);
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const [desde, hasta] = v.rango;
    const payload = {
      ambito: v.ambito,
      sucursalId: v.ambito === 'sucursal' ? v.sucursalId : null,
      empleadoId: v.ambito === 'empleado' ? v.empleadoId : null,
      vigenteDesde: desde ? iso(desde) : null,
      vigenteHasta: hasta ? iso(hasta) : desde ? iso(desde) : null,
      entradaMin: v.entradaMin,
      almuerzoMin: v.almuerzoMin,
      ventanaEntradaMin: v.ventanaEntradaMin,
      ventanaAlmuerzoMin: v.ventanaAlmuerzoMin,
      ventanaSalidaMin: v.ventanaSalidaMin,
    };
    const r = this.editando();
    try {
      if (r) await this.api.patch(`/config/tolerancias/${r.id}`, payload);
      else await this.api.post('/config/tolerancias', payload);
      this.modal.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }

  async borrar(r: ToleranciaDto): Promise<void> {
    try {
      await this.api.del(`/config/tolerancias/${r.id}`);
      this.toast.add({ severity: 'success', summary: 'Borrada' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
