import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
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

/** Un lugar del dia para acomodar: del horario, o la tarde de una feria (horas extra). */
interface Fila {
  /** El rol del motor; 'extra' para la tarde del sabado. */
  rol: string;
  etiqueta: string;
  /** 'HH:MM' del horario; null en la tarde. */
  esperado: string | null;
  nota: string | null;
  marcaId: number | null;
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
    MarcaFueraDialog,
  ],
  templateUrl: './editar-marcas.html',
  styleUrl: './editar-marcas.css',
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
  readonly filas = signal<Fila[]>([]);
  /** El lugar donde se esta agregando una marca manual (ahi mismo, con hora y motivo). */
  readonly agregandoEn = signal<number | null>(null);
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
    // Si ya tiene un lugar en el acomodo guardado, ese lugar ("Vuelve a la tarde").
    const fila = !this.acomodoCambiado() ? this.filas().find((f) => f.marcaId === m.id) : undefined;
    if (fila) return fila.etiqueta;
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

  /** "Sábado 14 de noviembre". */
  fechaLarga(): string {
    const f = this.fecha();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return f;
    const d = new Date(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10)));
    const dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const t = `${dias[d.getDay()]} ${d.getDate()} de ${meses[d.getMonth()]}`;
    return t[0]!.toUpperCase() + t.slice(1);
  }

  /** "Horario: 08:40 a 13:00" o "Sin horario este día: todo lo trabajado es horas extra". */
  horarioTexto(): string {
    const e = this.esperados();
    if (!e.length) return 'Sin horario este día: todo lo trabajado es horas extra.';
    const almuerzo = e.find((x) => x.rol === 'salida_descanso') && e.find((x) => x.rol === 'entrada_descanso');
    const base = `Horario: ${e[0]!.esperado.slice(0, 5)} a ${e[e.length - 1]!.esperado.slice(0, 5)}`;
    return almuerzo
      ? `${base}, almuerzo de ${e.find((x) => x.rol === 'salida_descanso')!.esperado.slice(0, 5)} a ${e.find((x) => x.rol === 'entrada_descanso')!.esperado.slice(0, 5)}.`
      : `${base}. Si trabajó la tarde, pon cuándo volvió y cuándo salió: cuenta como horas extra.`;
  }

  /** "08:51 · reloj", "21:34 · celular", "14:00 · manual". */
  textoMarca(m: MarcaDia): string {
    const de = m.origen === 'movil' ? 'celular' : m.origen === 'manual' ? 'manual' : 'reloj';
    return `${m.punchLocal.slice(11, 16)} · ${de}`;
  }

  /**
   * Siempre los cuatro lugares (2026-12-01): con almuerzo en el horario, los cuatro del
   * horario; sin almuerzo (el sabado de 08:40 a 13:00), la entrada y la salida del horario y,
   * para la tarde de una feria, «Vuelve a la tarde» y «Sale de la tarde», que son horas extra.
   * Cada lugar arranca con la marca que le puso el reporte.
   */
  private armarFilas(): void {
    const enDia = this.dia()?.marcasDelDia ?? [];
    const reales = new Set(this.marcas().map((m) => m.id));
    const usadas = new Set<number>();
    const filas: Fila[] = this.esperados().map((e) => {
      const x = enDia.find((y) => y.rol === e.rol && !usadas.has(y.marcacionId) && reales.has(y.marcacionId));
      if (x) usadas.add(x.marcacionId);
      return { rol: e.rol, etiqueta: this.labelRol(e.rol), esperado: e.esperado.slice(0, 5), nota: null, marcaId: x?.marcacionId ?? null };
    });
    const conAlmuerzo = filas.some((f) => f.rol === 'salida_descanso');
    if (filas.length && !conAlmuerzo) {
      const salida = filas.find((f) => f.rol === 'salida_jornada');
      if (salida) salida.nota = 'fin del horario';
      // La tarde: las marcas sueltas despues de la salida del horario, en orden.
      const finHorario = salida?.esperado ?? '00:00';
      const tarde = enDia.filter((y) => y.rol === null && reales.has(y.marcacionId) && !usadas.has(y.marcacionId) && y.hora.slice(0, 5) >= finHorario);
      // Una sola marca a la tarde: si es de las 17:00 en adelante, es la salida (la de una feria de noche).
      const sola = tarde.length === 1 ? tarde[0]! : null;
      const vuelve = sola ? (sola.hora.slice(0, 5) < '17:00' ? sola.marcacionId : null) : (tarde[0]?.marcacionId ?? null);
      const sale = sola ? (sola.hora.slice(0, 5) >= '17:00' ? sola.marcacionId : null) : tarde.length > 1 ? tarde[tarde.length - 1]!.marcacionId : null;
      filas.push(
        { rol: 'extra', etiqueta: 'Vuelve a la tarde', esperado: null, nota: 'horas extra', marcaId: vuelve },
        { rol: 'extra', etiqueta: 'Sale de la tarde', esperado: null, nota: 'horas extra', marcaId: sale },
      );
    }
    this.filas.set(filas);
    this.acomodoCambiado.set(false);
    this.agregandoEn.set(null);
  }

  /** Como quedo ese lugar: "6 min tarde", "a tiempo", "12 min antes", "horas extra". */
  estadoDe(f: Fila): string {
    const m = this.marcas().find((x) => x.id === f.marcaId);
    if (!m) return f.esperado ? 'sin marca' : '';
    if (f.rol === 'extra' || !f.esperado) return 'horas extra';
    const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
    const dif = min(m.punchLocal.slice(11, 16)) - min(f.esperado);
    const entra = f.rol === 'entrada_jornada' || f.rol === 'entrada_descanso';
    if (entra) return dif > 0 ? `${dif} min tarde` : 'a tiempo';
    if (dif < 0) return `${-dif} min antes`;
    return f.rol === 'salida_jornada' && dif > 0 ? `${this.horasTexto(dif / 60)} después` : 'a tiempo';
  }

  tonoDe(f: Fila): string {
    const e = this.estadoDe(f);
    return e.endsWith('tarde') || e.endsWith('antes') ? 'naranja' : e === 'sin marca' ? 'gris' : e === 'horas extra' || e.endsWith('después') ? 'azul' : 'verde';
  }

  /** Pone esa marca en ese lugar; si estaba en otro, ese queda sin marca. */
  ponerEn(i: number, valor: string): void {
    const id = valor === '' ? null : Number(valor);
    this.filas.update((l) => l.map((f, j) => (j === i ? { ...f, marcaId: id } : id !== null && f.marcaId === id ? { ...f, marcaId: null } : f)));
    this.acomodoCambiado.set(true);
  }

  /** "Agregar" en un lugar sin marca: la hora (la del horario, si tiene) y el motivo, ahi mismo. */
  abrirAgregar(i: number): void {
    this.agregandoEn.set(i);
    this.hora.set(this.filas()[i]?.esperado ?? '');
    this.motivo.set('');
  }

  /** Agrega la marca manual y la deja en ese lugar: el dia queda acomodado. */
  async agregarEn(i: number): Promise<void> {
    const id = this.empleadoId();
    if (!id || !/^([01]\d|2[0-3]):[0-5]\d$/.test(this.hora()) || this.motivo().trim().length < 3) {
      this.toast.add({ severity: 'warn', summary: 'Escribe la hora (HH:MM) y el motivo' });
      return;
    }
    this.guardando.set(true);
    try {
      const nueva = await this.api.post<{ id: number }>('/marcaciones/manual', { empleadoId: id, fecha: this.fecha(), hora: this.hora(), motivo: this.motivo().trim() });
      this.filas.update((l) => l.map((f, j) => (j === i ? { ...f, marcaId: nueva.id } : f)));
      await this.guardar(this.acomodoDeFilas(), 'Marca agregada en su lugar');
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo agregar', detail: msg(e) });
      this.guardando.set(false);
    }
  }

  private acomodoDeFilas(): Array<{ marcacionId: number; rol: string }> {
    return [
      ...this.filas().flatMap((f) => (f.marcaId !== null ? [{ marcacionId: f.marcaId, rol: f.rol }] : [])),
      ...this.extras().map((m) => ({ marcacionId: m.id, rol: 'extra' })),
    ];
  }

  async guardarAcomodo(): Promise<void> {
    if (!this.empleadoId()) return;
    await this.guardar(this.acomodoDeFilas(), 'Día acomodado');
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
