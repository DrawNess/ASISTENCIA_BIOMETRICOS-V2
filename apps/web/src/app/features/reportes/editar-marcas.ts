import { Component, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TagModule } from 'primeng/tag';
import { ApiService, type DiaReporteDto } from '../../core/api.service';
import { MarcaFueraDialog } from '../marcas-fuera/marca-fuera-dialog';

interface MarcaDia {
  id: number;
  punchLocal: string;
  origen: string;
  motivo: string | null;
  /** El reloj donde marcó (null: celular o a mano). */
  reloj?: string | null;
  /** Lo que eligió RR.HH. que sea esta marca (ADR-132). */
  eleccion?: { rol: string; por: string; en: string } | null;
  /** Desde la app del celular (ADR-066): la foto, la ubicación y la revisión del jefe. */
  movil: {
    id: number;
    estado: 'por_revisar' | 'aceptada' | 'rechazada';
    precisionM: number;
    alertas: string[];
    foto: string | null;
  } | null;
}

/**
 * Editor de marcas manuales de un dia (docs V1 EDICION_MANUAL_MARCAS).
 * El biometrico no se toca; se agregan marcas manuales con motivo obligatorio
 * y el motor las asigna por proximidad, igual que una marca real.
 */
@Component({
  selector: 'app-editar-marcas',
  imports: [
    DatePipe,
    FormsModule,
    DialogModule,
    ButtonModule,
    InputTextModule,
    TagModule,
    MarcaFueraDialog,
  ],
  templateUrl: './editar-marcas.html',
})
export class EditarMarcas {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly visible = model(false);
  readonly empleadoId = input<number | null>(null);
  readonly nombre = input('');
  readonly fecha = input('');
  /** horas esperadas del turno, para orientar (ej. "Entrada 08:40") */
  readonly esperados = input<Array<{ rol: string; esperado: string }>>([]);
  /** El día como lo calcula el reporte: lo que es cada marca y los tramos extra (ADR-132). */
  readonly dia = input<DiaReporteDto | null>(null);
  readonly cambio = output<void>();

  /** Elegir qué es una marca rige desde el 28/11 (ADR-132). */
  readonly puedeElegir = computed(() => this.fecha() >= MARCAS_EXTRA_DESDE);

  readonly marcas = signal<MarcaDia[]>([]);
  readonly hora = signal('');
  readonly motivo = signal('');
  readonly guardando = signal(false);
  /** La marca desde el celular abierta en su ventana. */
  readonly marcaMovil = signal<number | null>(null);
  readonly verMovil = signal(false);

  /** Después de aceptar o rechazar desde la ventana: el día puede cambiar. */
  async movilCambio(): Promise<void> {
    await this.cargar();
    this.cambio.emit();
  }

  /** Lo que es esa marca en el día calculado: "Entrada", "Salida", "Marca extra". */
  queEs(m: MarcaDia): string {
    const x = this.dia()?.marcasDelDia?.find((y) => y.marcacionId === m.id);
    if (!x) return '';
    return x.rol ? this.labelRol(x.rol) + (x.elegida ? ' (elegida)' : '') : 'Marca extra';
  }

  rolDe(m: MarcaDia): string | null {
    return this.dia()?.marcasDelDia?.find((y) => y.marcacionId === m.id)?.rol ?? null;
  }

  async elegir(m: MarcaDia, rol: 'entrada_jornada' | 'salida_jornada' | null): Promise<void> {
    this.guardando.set(true);
    try {
      await this.api.post(`/marcaciones/${m.id}/rol`, { rol });
      this.toast.add({
        severity: 'success',
        summary: rol ? `Las ${m.punchLocal.slice(11, 16)} quedan como ${this.labelRol(rol).toLowerCase()}` : 'Vuelve a lo automático',
      });
      await this.cargar();
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }

  /** "4 h 30 min". */
  horasTexto(h: number): string {
    const min = Math.round((h || 0) * 60);
    const hh = Math.floor(min / 60);
    const mm = min % 60;
    return hh === 0 ? `${mm} min` : mm ? `${hh} h ${mm} min` : `${hh} h`;
  }

  private readonly rolLabel: Record<string, string> = {
    entrada_jornada: 'Entrada',
    salida_descanso: 'Salida almuerzo',
    entrada_descanso: 'Regreso almuerzo',
    salida_jornada: 'Salida',
  };

  constructor() {
    effect(() => {
      if (this.visible() && this.empleadoId() && this.fecha()) void this.cargar();
    });
  }

  labelRol(rol: string): string {
    return this.rolLabel[rol] ?? rol;
  }

  private async cargar(): Promise<void> {
    const id = this.empleadoId();
    if (!id) return;
    this.marcas.set(
      await this.api.get<MarcaDia[]>('/marcaciones/dia', { empleadoId: id, fecha: this.fecha() }),
    );
    this.hora.set('');
    this.motivo.set('');
  }

  async agregar(): Promise<void> {
    const id = this.empleadoId();
    if (!id || !/^([01]\d|2[0-3]):[0-5]\d$/.test(this.hora()) || this.motivo().trim().length < 3) {
      this.toast.add({ severity: 'warn', summary: 'Completa hora (HH:MM) y motivo' });
      return;
    }
    this.guardando.set(true);
    try {
      await this.api.post('/marcaciones/manual', {
        empleadoId: id,
        fecha: this.fecha(),
        hora: this.hora(),
        motivo: this.motivo().trim(),
      });
      this.toast.add({ severity: 'success', summary: 'Marca agregada' });
      await this.cargar();
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }

  async borrar(m: MarcaDia): Promise<void> {
    try {
      await this.api.del(`/marcaciones/manual/${m.id}`);
      this.toast.add({ severity: 'success', summary: 'Marca borrada' });
      await this.cargar();
      this.cambio.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    }
  }
}

/** Desde este día se elige qué es una marca y se cuentan los tramos extra (ADR-132). */
const MARCAS_EXTRA_DESDE = '2026-11-28';

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
