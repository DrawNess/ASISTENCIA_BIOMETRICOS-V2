import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { CheckboxModule } from 'primeng/checkbox';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService, type SucursalDto } from '../../core/api.service';
import { textoDuracion } from '@asistencia/shared';
import { diaCorto, mesLargo } from '../permisos/permiso-vista';
import { dias, fechaCorta } from './vacaciones-modelo';

interface Colectiva {
  id: number;
  desde: string;
  hasta: string;
  medioDia: boolean;
  /** 'manana' | 'tarde' (ADR-096); null en las de antes. */
  mitad?: string | null;
  motivo: string;
  comunicado: string;
  /** Codigos de sucursal; null = toda la empresa. */
  alcance: string[] | null;
  personas: number;
  creado: string;
  anulada: string | null;
  /** 'VC-00001' si la aprobo Gerencia General en el ERP: se anula alla. */
  erpId?: string | null;
}

interface Previa {
  personas: Array<{ empleadoId: number; nombre: string; pin: string; sucursal: string; area: string | null; dias: number; fuera: string | null }>;
  entran: number;
  quedanFuera: number;
}

/**
 * Vacaciones colectivas (ADR-060): un comunicado de la empresa para toda la
 * gente o para algunas sucursales. A cada persona le descuenta los dias
 * habiles de su horario, como un permiso de vacacion aprobado. Se mira quien
 * entra antes de registrarla; anularla anula esos permisos.
 */
@Component({
  selector: 'app-vacaciones-colectivas',
  imports: [RouterLink, FormsModule, CheckboxModule, ConfirmDialogModule, InputTextModule],
  providers: [ConfirmationService],
  templateUrl: './vacaciones-colectivas.html',
})
export class VacacionesColectivas implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);

  readonly dias = dias;
  readonly fechaCorta = fechaCorta;

  readonly diaCorto = diaCorto;

  readonly lista = signal<Colectiva[] | null>(null);
  /** Con el ERP, las colectivas se configuran alla (2026-11-18): no hay formulario para una nueva. */
  readonly desdeErp = signal(false);
  readonly sucursales = signal<SucursalDto[]>([]);
  readonly feriados = signal<ReadonlyMap<string, string>>(new Map());

  // ---- la nueva: los dias se eligen como en la Nueva solicitud, con dos toques ----
  /** Mes que muestra el calendario (anio, mes 0-11). */
  readonly mes = signal(mesDe(new Date()));
  readonly desde = signal<string | null>(null);
  /** null = un solo dia (el de "desde"). */
  readonly hasta = signal<string | null>(null);
  private readonly desdeIso = computed(() => this.desde() ?? '');
  private readonly hastaIso = computed(() => this.hasta() ?? this.desde() ?? '');
  readonly medioDia = signal(false);
  /** Con medio dia, la manana o la tarde (ADR-096): el resto del dia se trabaja. */
  readonly mitad = signal<'manana' | 'tarde'>('tarde');
  readonly motivo = signal('');
  readonly comunicado = signal('');
  readonly todaLaEmpresa = signal(true);
  readonly elegidas = signal<number[]>([]);
  readonly previa = signal<Previa | null>(null);
  readonly mirando = signal(false);
  readonly guardando = signal(false);

  /** Medio dia solo tiene sentido en un dia. */
  readonly unDia = computed(() => !!this.desdeIso() && this.desdeIso() === this.hastaIso());
  readonly completa = computed(
    () =>
      !!this.desdeIso() &&
      !!this.hastaIso() &&
      this.desdeIso() <= this.hastaIso() &&
      this.motivo().trim().length >= 3 &&
      this.comunicado().trim().length >= 3 &&
      (this.todaLaEmpresa() || this.elegidas().length > 0),
  );

  /** El mes con los dias elegidos, los domingos y los feriados. */
  readonly calendario = computed(() => {
    const { a, m } = this.mes();
    const desde = this.desdeIso();
    const hasta = this.hastaIso();
    const hoy = isoDe(new Date());
    const feriados = this.feriados();
    const vacios = (new Date(a, m, 1).getDay() + 6) % 7;
    const ultimo = new Date(a, m + 1, 0).getDate();
    const dias = [];
    for (let d = 1; d <= ultimo; d++) {
      const f = isoDe(new Date(a, m, d));
      const dow = new Date(a, m, d).getDay();
      dias.push({
        fecha: f,
        dia: d,
        finde: dow === 0 || dow === 6,
        feriado: feriados.get(f) ?? null,
        hoy: f === hoy,
        elegido: !!desde && f >= desde && f <= hasta,
      });
    }
    return { titulo: mesLargo(a, m), vacios: Array.from({ length: vacios }), dias };
  });

  async ngOnInit(): Promise<void> {
    const [r, sucursales] = await Promise.all([this.cargarLista(), this.api.get<SucursalDto[]>('/sucursales')]);
    this.feriados.set(new Map(r.feriados.map((f) => [f.fecha, f.nombre])));
    this.sucursales.set(sucursales);
  }

  private async cargarLista() {
    const r = await this.api.get<{ registradas: Colectiva[]; feriados: Array<{ fecha: string; nombre: string }>; desdeErp?: boolean }>('/vacaciones/colectivas');
    this.lista.set(r.registradas);
    this.desdeErp.set(r.desdeErp === true);
    return r;
  }

  moverMes(delta: number): void {
    this.mes.update(({ a, m }) => mesDe(new Date(a, m + delta, 1)));
  }

  /**
   * Como en la Nueva solicitud: el primer toque marca el dia, el segundo
   * cierra el rango (hacia adelante o hacia atras) y un tercero empieza de
   * nuevo. Tocar el unico dia elegido lo quita.
   */
  elegirDia(f: string): void {
    const d = this.desde();
    if (!d || this.hasta()) {
      this.desde.set(f);
      this.hasta.set(null);
    } else if (f === d) {
      this.desde.set(null);
    } else if (f > d) {
      this.hasta.set(f);
    } else {
      this.hasta.set(d);
      this.desde.set(f);
    }
    if (!this.unDia()) this.medioDia.set(false);
    this.previa.set(null);
  }

  /** Quitar "desde" deja solo el ultimo dia; quitar "hasta", solo el primero. */
  quitar(cual: 'desde' | 'hasta'): void {
    const h = this.hasta();
    if (!h) this.desde.set(null);
    else if (cual === 'desde') this.desde.set(h);
    this.hasta.set(null);
    this.previa.set(null);
  }

  /** Cualquier cambio en el formulario invalida la vista previa. */
  cambio<T>(s: { set(v: T): void }, v: T): void {
    s.set(v);
    this.previa.set(null);
  }

  alternarSucursal(id: number, marcada: boolean): void {
    this.elegidas.update((l) => (marcada ? [...l, id] : l.filter((x) => x !== id)));
    this.previa.set(null);
  }

  private cuerpo() {
    return {
      desde: this.desdeIso(),
      hasta: this.hastaIso(),
      medioDia: this.unDia() && this.medioDia(),
      ...(this.unDia() && this.medioDia() ? { mitad: this.mitad() } : {}),
      motivo: this.motivo().trim(),
      comunicado: this.comunicado().trim(),
      sucursalIds: this.todaLaEmpresa() ? [] : this.elegidas(),
    };
  }

  async mirar(): Promise<void> {
    this.mirando.set(true);
    try {
      this.previa.set(await this.api.post<Previa>('/vacaciones/colectivas/previa', this.cuerpo()));
    } catch (e) {
      this.error('No se pudo calcular', e);
    } finally {
      this.mirando.set(false);
    }
  }

  async registrar(): Promise<void> {
    this.guardando.set(true);
    try {
      const r = await this.api.post<{ personas: number; quedanFuera: number }>('/vacaciones/colectivas', this.cuerpo());
      this.toast.add({
        severity: 'success',
        summary: 'Vacación colectiva registrada',
        detail: `${r.personas} ${r.personas === 1 ? 'persona' : 'personas'}${r.quedanFuera ? `; ${r.quedanFuera} quedaron fuera` : ''}`,
      });
      this.desde.set(null);
      this.hasta.set(null);
      this.medioDia.set(false);
      this.motivo.set('');
      this.comunicado.set('');
      this.previa.set(null);
      await this.cargarLista();
    } catch (e) {
      this.error('No se pudo registrar', e);
    } finally {
      this.guardando.set(false);
    }
  }

  anular(c: Colectiva): void {
    this.confirmar.confirm({
      header: 'Anular la vacación colectiva',
      message: `"${c.motivo}" (${this.rango(c)}): se anulan los ${c.personas} permisos y a cada persona le vuelven esos días.`,
      icon: 'pi pi-undo',
      acceptLabel: 'Anular',
      rejectLabel: 'Volver',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: async () => {
        try {
          await this.api.post(`/vacaciones/colectivas/${c.id}/anular`, {});
          this.toast.add({ severity: 'success', summary: 'Vacación colectiva anulada' });
          await this.cargarLista();
        } catch (e) {
          this.error('No se pudo anular', e);
        }
      },
    });
  }

  rango(c: { desde: string; hasta: string; medioDia: boolean; mitad?: string | null }): string {
    const r = c.desde === c.hasta ? fechaCorta(c.desde) : `${fechaCorta(c.desde)} al ${fechaCorta(c.hasta)}`;
    return c.medioDia ? `${r}, ${textoDuracion(c)}` : r;
  }

  private error(titulo: string, e: unknown): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}

function mesDe(d: Date): { a: number; m: number } {
  return { a: d.getFullYear(), m: d.getMonth() };
}

/** La fecha del calendario como YYYY-MM-DD, sin pasar por UTC (evita el corrimiento de zona). */
function isoDe(d: Date | null): string {
  if (!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
