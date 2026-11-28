import { Component, OnInit, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ApiService } from '../../core/api.service';
import { Avatar } from '../../core/avatar';

/** Un dia con marcas del celular fuera del horario (GET /horas-extra/fuera-horario, ADR-107). */
export interface DiaFueraHorario {
  empleadoId: number;
  empleado: { nombre: string; area: string | null; sucursal: string; fotoUrl: string | null };
  fecha: string;
  tipo: 'laborable' | 'descanso' | 'feriado';
  tipoTexto: string;
  factor: number;
  horario: string | null;
  marcas: Array<{
    id: number;
    marcacionId?: number | null;
    hora: string;
    fuera: boolean;
    origen?: 'biometrico' | 'manual' | 'movil';
    estado: 'por_revisar' | 'aceptada' | 'rechazada';
    comentario: string | null;
  }>;
  /** Lo trabajado fuera del horario, por tramos (ADR-132, desde el 28/11). */
  tramos?: Array<{ desde: string; hasta: string; horas: number }>;
  horasTrabajadas: number;
  horasMarcadas: number;
  horasPropuestas: number;
  montoPropuesto: number | null;
  decision: {
    id: number;
    cuenta: boolean;
    horas: number | null;
    nota: string | null;
    por: string | null;
    en: string | null;
    avisadoEn: string | null;
  } | null;
}

interface FueraHorarioDto {
  mes: string;
  pendientes: number;
  dias: DiaFueraHorario[];
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** El mes de hoy, como YYYY-MM (hora de La Paz). */
export function mesActual(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .slice(0, 7);
}

/**
 * Las marcas del celular fuera del horario (ADR-107): las hechas antes de la
 * entrada o despues de la salida, o en un dia sin turno. RR.HH. decide si
 * cuentan como horas extra; la persona no ve nada hasta fin de mes, cuando le
 * llega un aviso con lo que valio. Hasta ese aviso, la decision se cambia.
 */
@Component({
  selector: 'app-fuera-horario',
  imports: [Avatar, FormsModule, DialogModule],
  template: `
    <section class="pm-card fh-seccion">
      <div class="fh-cabecera">
        <div class="fh-mes">
          <button type="button" class="fh-flecha" aria-label="Mes anterior" (click)="moverMes(-1)">
            <i class="pi pi-chevron-left"></i>
          </button>
          <b>{{ tituloMes() }}</b>
          <button
            type="button"
            class="fh-flecha"
            aria-label="Mes siguiente"
            [disabled]="esMesActual()"
            (click)="moverMes(1)"
          >
            <i class="pi pi-chevron-right"></i>
          </button>
        </div>
        @if (datos(); as d) {
          <span class="pm-muted text-sm">{{
            d.pendientes === 1 ? '1 día por decidir' : d.pendientes + ' días por decidir'
          }}</span>
        }
      </div>
      <p class="pm-muted mb-3 text-sm">
        Las marcas hechas después de la salida o antes de la entrada (por más del mínimo de las
        reglas de horas extra), o en un día sin turno: desde el 28/11, del reloj, del celular o a
        mano; antes, solo las del celular. Las deciden el jefe directo de la persona o RR.HH.: las
        que cuentan van a la planilla del mes como horas extra aprobadas. La persona no ve nada
        mientras tanto; a fin de mes le avisamos qué días cuentan y cuáles no.
      </p>

      @if (cargando() && !datos()) {
        <p class="pm-muted">Cargando…</p>
      } @else if (!datos()?.dias?.length) {
        <p class="pm-muted">No hay marcas fuera del horario en {{ tituloMes() }}.</p>
      } @else {
        <div class="fh-scroll">
          <table class="fh-tabla">
            <thead>
              <tr>
                <th>Persona</th>
                <th>Día</th>
                <th>Marcas del día</th>
                <th class="fh-der">Horas de más</th>
                <th>Decisión</th>
              </tr>
            </thead>
            <tbody>
              @for (d of datos()!.dias; track d.empleadoId + '|' + d.fecha) {
                <tr>
                  <td>
                    <div class="fh-persona">
                      <app-avatar
                        [nombre]="d.empleado.nombre"
                        [fotoUrl]="d.empleado.fotoUrl"
                        [tam]="30"
                      />
                      <span>
                        <b>{{ d.empleado.nombre }}</b>
                        <small class="pm-muted">{{ d.empleado.area ?? d.empleado.sucursal }}</small>
                      </span>
                    </div>
                  </td>
                  <td>
                    {{ diaLargo(d.fecha) }}
                    <small class="pm-muted">{{
                      d.horario ? 'Horario ' + d.horario : d.tipoTexto
                    }}</small>
                  </td>
                  <td>
                    <div class="fh-horas">
                      @for (m of d.marcas; track m.id) {
                        <span
                          class="fh-hora"
                          [class.fh-fuera]="m.fuera"
                          [title]="(m.fuera ? 'Fuera del horario' : 'Dentro del horario') + ' · ' + origenTexto(m.origen)"
                          >@if (m.origen === 'movil') {<i class="pi pi-mobile fh-ico" aria-hidden="true"></i>}{{
                            m.hora.slice(0, 5)
                          }}</span
                        >
                      }
                    </div>
                    @if (d.tramos?.length) {
                      <small class="pm-muted"
                        >Extra: {{ tramosTexto(d) }}</small
                      >
                    }
                    @if (comentario(d); as c) {
                      <small class="fh-comentario">“{{ c }}”</small>
                    }
                    @if (porRevisar(d)) {
                      <small class="pm-muted">Hay marcas que el jefe todavía no revisó.</small>
                    }
                  </td>
                  <td class="fh-der">
                    {{ horasTexto(d.horasPropuestas) }}
                    <small class="pm-muted"
                      >{{ d.tipoTexto
                      }}{{ d.horasPropuestas ? ' · ×' + factorTexto(d.factor) : '' }}</small
                    >
                  </td>
                  <td>
                    @if (d.decision; as x) {
                      <span class="fh-estado" [class.fh-si]="x.cuenta" [class.fh-no]="!x.cuenta">
                        {{ x.cuenta ? 'Cuenta · ' + horasTexto(x.horas ?? 0) : 'No cuenta' }}
                      </span>
                      <small class="pm-muted">{{
                        x.avisadoEn
                          ? 'Avisado el ' + fechaCorta(x.avisadoEn)
                          : 'Se avisa a fin de mes'
                      }}</small>
                      @if (!x.avisadoEn) {
                        <button type="button" class="fh-link" (click)="abrir(d)">Cambiar</button>
                      }
                    } @else {
                      <button
                        type="button"
                        class="pm-btn pm-btn-primario pm-btn-chico"
                        (click)="abrir(d)"
                      >
                        Decidir
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <p-dialog
      header="¿Cuentan como horas extra?"
      [visible]="!!decidiendo()"
      (visibleChange)="!$event && decidiendo.set(null)"
      [modal]="true"
      [style]="{ width: '30rem', maxWidth: '95vw' }"
      [draggable]="false"
    >
      @if (decidiendo(); as d) {
        <div class="flex flex-col gap-3 text-sm">
          <div>
            <b>{{ d.empleado.nombre }}</b> · {{ diaLargo(d.fecha) }}
            <div class="pm-muted">
              {{ d.horario ? 'Horario ' + d.horario : d.tipoTexto }} · fuera del horario:
              {{ fueraTexto(d) }}
            </div>
          </div>
          <label class="fh-opcion">
            <input type="radio" name="fh-cuenta" [value]="true" [(ngModel)]="cuenta" />
            <span
              ><b>Cuentan como horas extra</b
              ><small class="pm-muted"
                >Van a la planilla del mes como horas extra aprobadas.</small
              ></span
            >
          </label>
          @if (cuenta) {
            <label class="fh-campo">
              <span>Horas</span>
              <input type="number" min="0.25" max="24" step="0.25" [(ngModel)]="horas" />
              <small class="pm-muted">
                {{
                  d.horasPropuestas
                    ? 'Con las reglas salen ' + horasTexto(d.horasPropuestas) + '.'
                    : 'Con las reglas no salen horas: escribe cuántas cuentan.'
                }}
              </small>
            </label>
          }
          <label class="fh-opcion">
            <input type="radio" name="fh-cuenta" [value]="false" [(ngModel)]="cuenta" />
            <span
              ><b>No cuentan</b
              ><small class="pm-muted"
                >La marca sigue valiendo para la asistencia; solo no se pagan como horas
                extra.</small
              ></span
            >
          </label>
          <label class="fh-campo">
            <span>Nota (opcional; la persona la ve a fin de mes)</span>
            <textarea rows="2" maxlength="500" [(ngModel)]="nota"></textarea>
          </label>
          <p class="pm-muted m-0 text-xs">
            La persona no ve esta decisión hasta fin de mes. Hasta entonces la puedes cambiar.
          </p>
          <div class="flex justify-end gap-2">
            <button type="button" class="pm-btn pm-btn-suave" (click)="decidiendo.set(null)">
              Volver
            </button>
            <button
              type="button"
              class="pm-btn pm-btn-primario"
              [disabled]="guardando() || (cuenta && !(horas && horas > 0))"
              (click)="guardar()"
            >
              Guardar
            </button>
          </div>
        </div>
      }
    </p-dialog>
  `,
  styles: `
    .fh-seccion {
      padding: 16px 18px;
    }
    .fh-cabecera {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 8px;
    }
    .fh-mes {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 15px;
    }
    .fh-flecha {
      border: 1px solid var(--surface-300, #d8dde6);
      background: transparent;
      border-radius: 999px;
      width: 30px;
      height: 30px;
      cursor: pointer;
    }
    .fh-flecha:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .fh-scroll {
      overflow-x: auto;
    }
    .fh-tabla {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    .fh-tabla th {
      text-align: left;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: var(--text-color-secondary, #5b6478);
      padding: 8px;
      border-bottom: 1px solid var(--surface-300, #d8dde6);
    }
    .fh-tabla td {
      padding: 10px 8px;
      border-bottom: 1px solid var(--surface-200, #e6e9ef);
      vertical-align: top;
    }
    .fh-tabla small {
      display: block;
      font-size: 11.5px;
    }
    .fh-der {
      text-align: right;
      white-space: nowrap;
    }
    .fh-persona {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .fh-horas {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .fh-hora {
      font-variant-numeric: tabular-nums;
      border-radius: 6px;
      padding: 1px 6px;
      background: var(--surface-100, #f1f3f6);
    }
    .fh-ico {
      font-size: 10px;
      margin-right: 3px;
    }
    .fh-fuera {
      background: #fff3e3;
      color: #a35a00;
      font-weight: 700;
    }
    .fh-comentario {
      margin-top: 4px;
      overflow-wrap: anywhere;
    }
    .fh-estado {
      font-weight: 700;
    }
    .fh-si {
      color: #2e7d32;
    }
    .fh-no {
      color: #a34a00;
    }
    .fh-link {
      border: 0;
      background: transparent;
      color: #0b4db5;
      cursor: pointer;
      padding: 0;
      font-size: 12px;
      font-weight: 600;
    }
    .fh-opcion {
      display: flex;
      gap: 8px;
      align-items: flex-start;
      cursor: pointer;
    }
    .fh-opcion small,
    .fh-campo small {
      display: block;
    }
    .fh-campo {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .fh-campo input,
    .fh-campo textarea {
      border: 1px solid var(--surface-300, #d8dde6);
      border-radius: 8px;
      padding: 6px 8px;
      font: inherit;
    }
  `,
})
export class FueraHorario implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  /** Cuantos dias faltan decidir en el mes que se ve, para el numero de la pestaña. */
  readonly pendientes = output<number>();

  readonly mes = signal(mesActual());
  readonly datos = signal<FueraHorarioDto | null>(null);
  readonly cargando = signal(false);
  readonly decidiendo = signal<DiaFueraHorario | null>(null);
  readonly guardando = signal(false);
  cuenta = true;
  horas: number | null = null;
  nota = '';

  readonly tituloMes = computed(
    () => `${MESES[Number(this.mes().slice(5, 7)) - 1]} de ${this.mes().slice(0, 4)}`,
  );
  readonly esMesActual = computed(() => this.mes() >= mesActual());

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const d = await this.api.get<FueraHorarioDto>('/horas-extra/fuera-horario', {
        mes: this.mes(),
      });
      this.datos.set(d);
      if (this.mes() === mesActual()) this.pendientes.emit(d.pendientes);
    } catch (e) {
      this.datos.set(null);
      this.error(e, 'No se pudieron leer las marcas fuera del horario');
    } finally {
      this.cargando.set(false);
    }
  }

  moverMes(delta: number): void {
    const [a, m] = this.mes().split('-').map(Number) as [number, number];
    const total = a * 12 + (m - 1) + delta;
    this.mes.set(`${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`);
    this.datos.set(null);
    void this.cargar();
  }

  abrir(d: DiaFueraHorario): void {
    this.cuenta = d.decision ? d.decision.cuenta : true;
    this.horas = d.decision?.horas ?? (d.horasPropuestas || null);
    this.nota = d.decision?.nota ?? '';
    this.decidiendo.set(d);
  }

  async guardar(): Promise<void> {
    const d = this.decidiendo();
    if (!d) return;
    this.guardando.set(true);
    try {
      const nuevo = await this.api.post<DiaFueraHorario>('/horas-extra/fuera-horario', {
        empleadoId: d.empleadoId,
        fecha: d.fecha,
        cuenta: this.cuenta,
        ...(this.cuenta && this.horas ? { horas: Number(this.horas) } : {}),
        ...(this.nota.trim() ? { nota: this.nota.trim() } : {}),
      });
      this.datos.update((x) => {
        if (!x) return x;
        const dias = x.dias.map((y) =>
          y.empleadoId === nuevo.empleadoId && y.fecha === nuevo.fecha ? nuevo : y,
        );
        return { ...x, dias, pendientes: dias.filter((y) => !y.decision).length };
      });
      if (this.mes() === mesActual()) this.pendientes.emit(this.datos()?.pendientes ?? 0);
      this.toast.add({
        severity: 'success',
        summary: this.cuenta ? 'Cuentan como horas extra' : 'No cuentan como horas extra',
        detail: `${d.empleado.nombre}, ${this.diaLargo(d.fecha)}. Se le avisa a fin de mes.`,
      });
      this.decidiendo.set(null);
    } catch (e) {
      this.error(e, 'No se pudo guardar la decisión');
    } finally {
      this.guardando.set(false);
    }
  }

  diaLargo(iso: string): string {
    const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
    return `${DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
  }

  fechaCorta(iso: string): string {
    return new Intl.DateTimeFormat('es-BO', {
      timeZone: 'America/La_Paz',
      day: '2-digit',
      month: '2-digit',
    }).format(new Date(iso));
  }

  /** "1 h 30 min", "45 min", "0 h". */
  horasTexto(h: number): string {
    const min = Math.round((h || 0) * 60);
    const hh = Math.floor(min / 60);
    const mm = min % 60;
    return hh === 0 && mm === 0
      ? '0 h'
      : hh === 0
        ? `${mm} min`
        : mm
          ? `${hh} h ${mm} min`
          : `${hh} h`;
  }

  factorTexto(f: number): string {
    return Number.isInteger(f) ? String(f) : f.toFixed(2).replace('.', ',');
  }

  fueraTexto(d: DiaFueraHorario): string {
    return d.marcas
      .filter((m) => m.fuera)
      .map((m) => m.hora.slice(0, 5))
      .join(', ');
  }

  /** El comentario de la primera marca fuera del horario que tenga uno: dónde estaba o qué hacía (ADR-105). */
  comentario(d: DiaFueraHorario): string | null {
    return d.marcas.find((m) => m.fuera && m.comentario)?.comentario ?? null;
  }

  origenTexto(o: string | undefined): string {
    return o === 'biometrico' ? 'del reloj' : o === 'manual' ? 'a mano' : 'del celular';
  }

  /** "14:00 a 18:30, 20:00 a 22:00". */
  tramosTexto(d: DiaFueraHorario): string {
    return (d.tramos ?? []).map((t) => `${t.desde.slice(0, 5)} a ${t.hasta.slice(0, 5)}`).join(', ');
  }

  porRevisar(d: DiaFueraHorario): boolean {
    return d.marcas.some((m) => m.fuera && m.estado === 'por_revisar');
  }

  private error(e: unknown, titulo: string): void {
    const msg = e instanceof HttpErrorResponse ? (e.error?.message ?? e.message) : String(e);
    this.toast.add({
      severity: 'error',
      summary: titulo,
      detail: Array.isArray(msg) ? msg.join(' · ') : msg,
    });
  }
}
