import { afterNextRender, Component, computed, ElementRef, inject, input, output, viewChild } from '@angular/core';
import {
  ESTILO,
  MESES,
  horasLargas,
  marcasDelDia,
  posicion,
  tramo,
  tramosTrabajados,
  type DiaVista,
} from './estado-dia';

/** Linea de tiempo del panel: de 07 a 20 h. */
const DESDE = 7;
const HASTA = 20;

/**
 * Panel lateral del detalle de un dia (maqueta-asistencia-detalle-dia.html):
 * sale desde la derecha (desde abajo en el celular), con el fondo oscurecido.
 * Flechas para el dia anterior o siguiente sin cerrar; se cierra con la X, Esc
 * o tocando el fondo, y las flechas del teclado cambian de dia.
 */
@Component({
  selector: 'app-panel-dia',
  templateUrl: './panel-dia.html',
  host: { '(document:keydown)': 'tecla($event)' },
})
export class PanelDia {
  readonly dia = input.required<DiaVista>();
  readonly hayAnterior = input(false);
  readonly haySiguiente = input(false);
  readonly anterior = output<void>();
  readonly siguiente = output<void>();
  readonly cerrar = output<void>();
  readonly justificar = output<DiaVista>();
  readonly corregir = output<DiaVista>();

  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly previo = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

  readonly horas = [7, 9, 11, 13, 15, 17, 19];
  readonly estilo = ESTILO;
  readonly marcas = computed(() => marcasDelDia(this.dia()));
  readonly trabajados = computed(() => tramosTrabajados(this.dia(), DESDE, HASTA));
  readonly esperado = computed(() => tramo(this.dia().entradaEsperada, this.dia().salidaEsperada, DESDE, HASTA));
  readonly marcadores = computed(() =>
    [this.dia().entrada, this.dia().salida].map((h) => posicion(h, DESDE, HASTA)).filter((p): p is number => p !== null),
  );
  readonly titulo = computed(() => `${this.dia().dia} de ${MESES[Number(this.dia().fecha.slice(5, 7)) - 1]}`);

  /** Etiquetas de arriba: el estado y lo que llama la atencion del dia. */
  readonly etiquetas = computed(() => {
    const v = this.dia();
    const d = v.dto;
    const e = ESTILO[v.estado];
    const lista: Array<{ texto: string; fondo: string; color: string }> = [];
    if (v.estado !== 'futuro') {
      lista.push({ texto: v.estado === 'retraso' ? `${v.etiqueta} · ${d.retrasoMin} min` : v.etiqueta, fondo: e.fondo, color: e.texto });
    }
    const conJornada = v.estado === 'asistio' || v.estado === 'retraso' || v.estado === 'sin_salida' || v.estado === 'en_curso';
    if (conJornada && v.tieneAlmuerzo && (!v.almuerzoSalida || !v.almuerzoRegreso)) {
      lista.push({ texto: 'Almuerzo sin marcar', fondo: '#fff1bf', color: '#7a5600' });
    }
    if (d.saleTempranoMin > 0) lista.push({ texto: `Salida anticipada · ${d.saleTempranoMin} min`, fondo: '#ffe3cc', color: '#8a3b00' });
    if (d.permiso && d.nMarcas > 0) lista.push({ texto: 'Marcó estando de permiso', fondo: '#f1f3f7', color: '#44506b' });
    // Feriado trabajado: el nombre del feriado, como decia la tabla vieja
    if (d.feriadoNombre && v.estado !== 'feriado') lista.push({ texto: `Feriado: ${d.feriadoNombre}`, fondo: '#f1f3f7', color: '#44506b' });
    return lista;
  });

  readonly horasTexto = computed(() => {
    const d = this.dia().dto;
    return d.horasTrabajadas > 0 ? horasLargas(d.horasTrabajadas) : '—';
  });

  constructor() {
    afterNextRender(() => this.panel()?.nativeElement.focus());
  }

  tecla(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      this.salir();
    } else if (e.key === 'ArrowLeft' && this.hayAnterior()) {
      e.preventDefault();
      this.anterior.emit();
    } else if (e.key === 'ArrowRight' && this.haySiguiente()) {
      e.preventDefault();
      this.siguiente.emit();
    }
  }

  /** Al cerrar, el foco vuelve a donde estaba (el dia o la fila que lo abrio). */
  salir(): void {
    this.cerrar.emit();
    this.previo?.focus?.();
  }

  color(tipo: string): string {
    return tipo === 'entrada' ? '#3fa34d' : tipo === 'salida' ? '#0b4db5' : tipo === 'almuerzo' ? '#c98a00' : '#8c8b91';
  }
}
