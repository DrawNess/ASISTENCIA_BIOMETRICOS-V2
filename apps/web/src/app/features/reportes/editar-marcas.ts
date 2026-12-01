import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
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

  /**
   * Acomodar el día (ADR-136): cada lugar del horario con la marca que va ahí. Arranca con lo
   * que calculó el reporte; lo que no va en ningún lugar queda como marca extra.
   */
  readonly filas = signal<Array<{ rol: string; esperado: string; marcaId: number | null }>>([]);
  readonly acomodoCambiado = signal(false);
  readonly hayElegidas = computed(() => this.marcas().some((m) => !!m.eleccion));
  /** Las marcas que no van en ningún lugar del horario: quedan como marca extra. */
  readonly extras = computed(() => this.marcas().filter((m) => !this.filas().some((f) => f.marcaId === m.id)));
  /** Las marcas elegidas tienen que ir en el orden del horario. */
  readonly fueraDeOrden = computed(() => {
    const horas = this.filas()
      .map((f) => this.marcas().find((m) => m.id === f.marcaId)?.punchLocal ?? null)
      .filter((h): h is string => h !== null);
    return horas.some((h, i) => i > 0 && h < horas[i - 1]!);
  });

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

  /** Si ese lugar lo corrigió RR.HH. en el ERP (ADR-136): "14:00 · corregida en el ERP por …". */
  deErp(i: number): string | null {
    const f = this.filas()[i];
    if (!f) return null;
    const base = ({ entrada_jornada: 'entrada', salida_descanso: 'salida_almuerzo', entrada_descanso: 'entrada_almuerzo', salida_jornada: 'salida' } as Record<string, string>)[f.rol];
    if (!base) return null;
    const n = this.filas().slice(0, i + 1).filter((x) => x.rol === f.rol).length;
    const o = this.dia()?.origenes?.[n === 1 ? base : `${base}_${n}`];
    if (o?.origen !== 'erp') return null;
    return `${(o.hora ?? '').slice(0, 5)} · corregida en el ERP${o.por ? ` por ${o.por}` : ''}${o.motivo ? ` · ${o.motivo}` : ''}`;
  }

  /** "08:51 · reloj", "21:34 · celular", "14:00 · manual". */
  textoMarca(m: MarcaDia): string {
    const de = m.origen === 'movil' ? 'celular' : m.origen === 'manual' ? 'manual' : 'reloj';
    return `${m.punchLocal.slice(11, 16)} · ${de}`;
  }

  /** Cada lugar con la marca que el reporte le puso (la n-ésima de ese rol, si hay dos almuerzos). */
  private armarFilas(): void {
    const enDia = this.dia()?.marcasDelDia ?? [];
    const usadas = new Set<number>();
    this.filas.set(
      this.esperados().map((e) => {
        const x = enDia.find((y) => y.rol === e.rol && !usadas.has(y.marcacionId) && this.marcas().some((m) => m.id === y.marcacionId));
        if (x) usadas.add(x.marcacionId);
        return { rol: e.rol, esperado: e.esperado, marcaId: x?.marcacionId ?? null };
      }),
    );
    this.acomodoCambiado.set(false);
  }

  /** Pone esa marca en ese lugar; si estaba en otro, ese queda sin marca. */
  ponerEn(i: number, valor: string): void {
    const id = valor === '' ? null : Number(valor);
    this.filas.update((l) => l.map((f, j) => (j === i ? { ...f, marcaId: id } : id !== null && f.marcaId === id ? { ...f, marcaId: null } : f)));
    this.acomodoCambiado.set(true);
  }

  /** "Agregar" en un lugar sin marca: deja lista la marca manual con la hora del horario. */
  prepararManual(esperado: string): void {
    this.hora.set(esperado.slice(0, 5));
    document.getElementById('marca-manual-motivo')?.focus();
  }

  async guardarAcomodo(): Promise<void> {
    const id = this.empleadoId();
    if (!id) return;
    const marcas = [
      ...this.filas().flatMap((f) => (f.marcaId !== null ? [{ marcacionId: f.marcaId, rol: f.rol }] : [])),
      ...this.extras().map((m) => ({ marcacionId: m.id, rol: 'extra' })),
    ];
    await this.guardar(marcas, 'Día acomodado');
  }

  async automatico(): Promise<void> {
    await this.guardar([], 'Vuelve a lo automático');
  }

  private async guardar(marcas: Array<{ marcacionId: number; rol: string }>, aviso: string): Promise<void> {
    this.guardando.set(true);
    try {
      await this.api.put('/marcaciones/acomodo', { empleadoId: this.empleadoId(), fecha: this.fecha(), marcas });
      this.toast.add({ severity: 'success', summary: aviso });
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
    entrada_descanso: 'Entrada almuerzo',
    salida_jornada: 'Salida',
  };

  constructor() {
    effect(() => {
      if (this.visible() && this.empleadoId() && this.fecha()) void this.cargar();
    });
    // Cada vez que llegan las marcas o el día recalculado, el acomodo vuelve a lo que hay guardado.
    effect(() => {
      this.marcas();
      this.dia();
      this.esperados();
      untracked(() => this.armarFilas());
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

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
