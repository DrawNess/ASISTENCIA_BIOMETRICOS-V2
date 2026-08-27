import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import {
  ApiService,
  type ComandoDto,
  type DispositivoDto,
  type SucursalDto,
} from '../../core/api.service';

interface HorarioDto {
  id: number;
  nombre: string;
}

@Component({
  selector: 'app-equipos',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    FormsModule,
    TableModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    CheckboxModule,
    TagModule,
    TooltipModule,
  ],
  templateUrl: './equipos.html',
})
export class Equipos implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);
  private timer: ReturnType<typeof setInterval> | undefined;

  readonly dispositivos = signal<DispositivoDto[]>([]);
  readonly sucursales = signal<SucursalDto[]>([]);
  readonly horarios = signal<HorarioDto[]>([]);
  readonly comandos = signal<ComandoDto[]>([]);
  readonly cargando = signal(true);
  readonly modalAbierto = signal(false);
  readonly editando = signal<DispositivoDto | null>(null);

  // Borrado con doble confirmacion (paso 1 -> paso 2)
  readonly eliminando = signal<DispositivoDto | null>(null);
  readonly pasoEliminar = signal<1 | 2>(1);
  readonly confirmoMarcas = signal(false);
  readonly borrando = signal(false);

  readonly form = this.fb.nonNullable.group({
    alias: '',
    sucursalId: 0,
    horarioSemanalId: null as number | null,
    autorizado: true,
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
    this.timer = setInterval(() => void this.cargar(false), 10_000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  async cargar(conSpinner = true): Promise<void> {
    if (conSpinner) this.cargando.set(true);
    try {
      const [dispositivos, sucursales, horarios] = await Promise.all([
        this.api.get<DispositivoDto[]>('/dispositivos'),
        this.api.get<SucursalDto[]>('/sucursales'),
        this.api.get<HorarioDto[]>('/horarios'),
      ]);
      this.dispositivos.set(dispositivos);
      this.sucursales.set(sucursales);
      this.horarios.set(horarios);
    } finally {
      this.cargando.set(false);
    }
  }

  severidad(estado: DispositivoDto['estado']): 'success' | 'danger' | 'secondary' {
    return estado === 'online' ? 'success' : estado === 'offline' ? 'danger' : 'secondary';
  }

  /** Reloj del equipo corrido >= 2 min (detectado por el receptor). */
  relojDesfasado(d: DispositivoDto): boolean {
    return Math.abs(d.clockOffsetS ?? 0) >= 120;
  }

  /** "+1h", "-15m", "+1h 30m": cuanto esta corrido el reloj del equipo. */
  textoReloj(d: DispositivoDto): string {
    const s = d.clockOffsetS ?? 0;
    const signo = s >= 0 ? '+' : '-';
    const totalMin = Math.round(Math.abs(s) / 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h > 0 && m > 0) return `${signo}${h}h ${m}m`;
    if (h > 0) return `${signo}${h}h`;
    return `${signo}${m}m`;
  }

  async abrirModal(d: DispositivoDto): Promise<void> {
    this.editando.set(d);
    this.form.setValue({
      alias: d.alias ?? '',
      sucursalId: d.sucursal.id,
      horarioSemanalId: d.horarioSemanal?.id ?? null,
      autorizado: d.autorizado,
    });
    this.modalAbierto.set(true);
    this.comandos.set(await this.api.get<ComandoDto[]>(`/dispositivos/${d.id}/comandos`));
  }

  async guardar(): Promise<void> {
    const d = this.editando();
    if (!d) return;
    const v = this.form.getRawValue();
    try {
      await this.api.patch(`/dispositivos/${d.id}`, {
        alias: v.alias.trim() || null,
        sucursalId: v.sucursalId,
        horarioSemanalId: v.horarioSemanalId,
        autorizado: v.autorizado,
      });
      this.modalAbierto.set(false);
      this.toast.add({ severity: 'success', summary: 'Guardado', detail: d.sn });
      await this.cargar(false);
    } catch {
      this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo guardar' });
    }
  }

  async resync(d: DispositivoDto): Promise<void> {
    try {
      const r = await this.api.post<{ comandoId: number }>(`/dispositivos/${d.id}/resync`, {});
      this.toast.add({
        severity: 'success',
        summary: 'Resync encolado',
        detail: `Comando ${r.comandoId}: el equipo lo recoge en su proximo poll (~10 s)`,
      });
    } catch {
      this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo encolar' });
    }
  }

  pedirEliminar(d: DispositivoDto): void {
    this.eliminando.set(d);
    this.pasoEliminar.set(1);
    this.confirmoMarcas.set(false);
  }

  async confirmarEliminar(): Promise<void> {
    const d = this.eliminando();
    if (!d) return;
    const marcas = d._count.marcaciones;
    if (marcas > 0 && !this.confirmoMarcas()) return;
    this.borrando.set(true);
    try {
      const q = marcas > 0 ? '?confirmarMarcas=true' : '';
      await this.api.del(`/dispositivos/${d.id}${q}`);
      this.toast.add({ severity: 'success', summary: 'Equipo eliminado', detail: d.alias || d.sn });
      this.eliminando.set(null);
      await this.cargar(false);
    } catch {
      this.toast.add({
        severity: 'error',
        summary: 'Error',
        detail: 'No se pudo eliminar el equipo',
      });
    } finally {
      this.borrando.set(false);
    }
  }
}
