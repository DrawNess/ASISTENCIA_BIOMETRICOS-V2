import { afterNextRender, Component, computed, effect, ElementRef, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, textoAsueto } from '../../core/api.service';
import { MarcaFueraDialog } from '../marcas-fuera/marca-fuera-dialog';
import { horasTexto } from '../permisos/hora-extra-vista';
import {
  ESTILO,
  MESES,
  horasLargas,
  marcasDelDia,
  posicion,
  tramo,
  tramosTrabajados,
  type DiaVista,
  type MarcaDia,
} from './estado-dia';

/** GET /mi-asistencia/dia: mis marcas del dia con su origen y las correcciones (ADR-041). */
interface MiDiaDto {
  marcas: Array<{
    id: number;
    hora: string;
    origen: 'biometrico' | 'manual' | 'api' | 'movil';
    motivo: string | null;
    equipo: string | null;
    sucursal: string | null;
    agregadaPor: string | null;
    /** Desde la app del celular (ADR-066). */
    movil: { id: number; estado: 'por_revisar' | 'aceptada' | 'rechazada'; precisionM: number; alertas: string[]; foto: string | null } | null;
  }>;
  /** Marcas desde el celular que el jefe rechazó: ya no cuentan en el día. */
  rechazadas?: Array<{ id: number; hora: string; motivo: string | null; por: string | null }>;
  cambios: Array<{ cuando: string; quien: string | null; accion: 'agrego' | 'borro'; hora: string; motivo: string | null }>;
}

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
  imports: [MarcaFueraDialog, RouterLink],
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
  readonly corregir = output<DiaVista>();

  private readonly api = inject(ApiService);
  /** Origen de cada marca y correcciones del dia; se piden al cambiar de dia y se guardan. */
  readonly detalle = signal<MiDiaDto | null>(null);
  readonly sinDetalle = signal(false);
  /** La marca desde el celular abierta en su ventana (foto y ubicación). */
  readonly marcaMovil = signal<number | null>(null);
  readonly verMovil = signal(false);
  private readonly detalles = new Map<string, MiDiaDto>();

  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly previo = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

  readonly horas = [7, 9, 11, 13, 15, 17, 19];
  /** Lo trabajado de mas ese dia, para pedir su pago (ADR-070). */
  readonly horasExtraTexto = computed(() => horasTexto(this.dia().dto.extrasHoras));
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
    // Medio día o permiso por horas (ADR-096): el resto del día se trabaja.
    const pp = d.permisoParcial;
    if (pp) {
      const texto = pp.mitad ? `Medio día de permiso por la ${pp.mitad === 'manana' ? 'mañana' : 'tarde'}` : `Permiso de ${pp.desde} a ${pp.hasta}`;
      lista.push({ texto, fondo: '#ece5ff', color: '#5b35b5' });
    }
    // El asueto del ERP, con su motivo (ADR-123)
    if (d.asueto) lista.push({ texto: textoAsueto(d.asueto, 'Ese día').replace(/^Ese día tienes asueto/, 'Asueto'), fondo: '#dff3fc', color: '#0b5f86' });
    // La tolerancia que puso RR.HH. por un paro o una marcha (ADR-134)
    const t = d.tolerancia;
    if (t) {
      const cuanto = t.minutos === null ? 'todo el día' : t.minutos < 60 ? `${t.minutos} min` : `${Math.floor(t.minutos / 60)} h${t.minutos % 60 ? ` ${t.minutos % 60} min` : ''}`;
      lista.push({ texto: `Tolerancia de ${cuanto}: ${t.motivo}`, fondo: '#e6f4ea', color: '#1e6b3a' });
    }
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
    effect(() => {
      const fecha = this.dia().fecha;
      untracked(() => void this.cargarDetalle(fecha));
    });
  }

  private async cargarDetalle(fecha: string): Promise<void> {
    const guardado = this.detalles.get(fecha);
    this.sinDetalle.set(false);
    if (guardado) {
      this.detalle.set(guardado);
      return;
    }
    this.detalle.set(null);
    try {
      const d = await this.api.get<MiDiaDto>('/mi-asistencia/dia', { fecha });
      this.detalles.set(fecha, d);
      if (this.dia().fecha === fecha) this.detalle.set(d);
    } catch {
      if (this.dia().fecha === fecha) this.sinDetalle.set(true);
    }
  }

  /** De donde salio la marca: "Biometrico · Oficina", "Celular" o "Manual · la agrego RRHH". */
  origenDe(m: MarcaDia): { texto: string; titulo: string | null; motivo: string | null; movilId?: number; foto?: string | null; revisar?: boolean } | null {
    const d = this.detalle();
    if (!d || !m.horaCompleta) return null;
    const x = d.marcas.find((k) => k.hora === m.horaCompleta) ?? d.marcas.find((k) => k.hora.slice(0, 5) === m.hora);
    if (!x) return null;
    switch (x.origen) {
      case 'biometrico':
        return { texto: ['Biométrico', x.sucursal].filter(Boolean).join(' · '), titulo: x.equipo ? `Equipo: ${x.equipo}` : null, motivo: null };
      case 'movil':
        return {
          texto: `Desde el celular · ${x.movil?.estado === 'aceptada' ? 'aceptada' : 'por revisar'}`,
          titulo: x.movil?.alertas.length ? x.movil.alertas.join('; ') : null,
          motivo: null,
          movilId: x.movil?.id,
          foto: x.movil?.foto ?? null,
          revisar: x.movil?.estado !== 'aceptada',
        };
      case 'manual':
        return { texto: `Manual · la agregó ${x.agregadaPor ?? 'RR.HH.'}`, titulo: null, motivo: x.motivo };
      default:
        return { texto: 'Cargada por el sistema', titulo: null, motivo: null };
    }
  }

  /** "28/09 15:59" */
  cuando(iso: string): string {
    const d = new Date(iso);
    const dos = (n: number) => String(n).padStart(2, '0');
    return `${dos(d.getDate())}/${dos(d.getMonth() + 1)} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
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
