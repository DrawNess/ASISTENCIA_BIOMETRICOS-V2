import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { CheckboxModule } from 'primeng/checkbox';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { DatePickerModule } from 'primeng/datepicker';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService, type SucursalDto } from '../../core/api.service';
import { dias, fechaCorta } from './vacaciones-modelo';

interface Colectiva {
  id: number;
  desde: string;
  hasta: string;
  medioDia: boolean;
  motivo: string;
  comunicado: string;
  /** Codigos de sucursal; null = toda la empresa. */
  alcance: string[] | null;
  personas: number;
  creado: string;
  anulada: string | null;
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
  imports: [RouterLink, FormsModule, CheckboxModule, ConfirmDialogModule, DatePickerModule, InputTextModule],
  providers: [ConfirmationService],
  templateUrl: './vacaciones-colectivas.html',
})
export class VacacionesColectivas implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);

  readonly dias = dias;
  readonly fechaCorta = fechaCorta;

  readonly lista = signal<Colectiva[] | null>(null);
  readonly sucursales = signal<SucursalDto[]>([]);

  // ---- la nueva ----
  readonly desde = signal<Date | null>(null);
  readonly hasta = signal<Date | null>(null);
  private readonly desdeIso = computed(() => isoDe(this.desde()));
  private readonly hastaIso = computed(() => isoDe(this.hasta()));
  readonly medioDia = signal(false);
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

  async ngOnInit(): Promise<void> {
    const [lista, sucursales] = await Promise.all([
      this.api.get<Colectiva[]>('/vacaciones/colectivas'),
      this.api.get<SucursalDto[]>('/sucursales'),
    ]);
    this.lista.set(lista);
    this.sucursales.set(sucursales);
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
      this.lista.set(await this.api.get<Colectiva[]>('/vacaciones/colectivas'));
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
          this.lista.set(await this.api.get<Colectiva[]>('/vacaciones/colectivas'));
        } catch (e) {
          this.error('No se pudo anular', e);
        }
      },
    });
  }

  rango(c: { desde: string; hasta: string; medioDia: boolean }): string {
    const r = c.desde === c.hasta ? fechaCorta(c.desde) : `${fechaCorta(c.desde)} al ${fechaCorta(c.hasta)}`;
    return c.medioDia ? `${r}, medio día` : r;
  }

  private error(titulo: string, e: unknown): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}

/** La fecha del calendario como YYYY-MM-DD, sin pasar por UTC (evita el corrimiento de zona). */
function isoDe(d: Date | null): string {
  if (!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
