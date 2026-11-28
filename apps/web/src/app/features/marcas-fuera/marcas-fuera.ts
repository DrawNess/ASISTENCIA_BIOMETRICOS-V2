import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import {
  ESTADO_CELULAR,
  ESTADO_MARCA,
  type CelularDto,
  type EstadoMarcaFuera,
  type MarcaFueraFila,
  type PersonaCelularDto,
} from './modelo';
import { Avatar } from '../../core/avatar';
import { FueraHorario, mesActual } from './fuera-horario';
import { MapaMarca } from './mapa-marca';

/** GET /marcas-fuera: una marca hecha desde el celular, fuera de la oficina (ADR-066). */
interface MarcaFuera extends MarcaFueraFila {
  empleado: {
    id: number;
    nombre: string;
    cargo: string | null;
    area: string | null;
    sucursal: string;
    fotoPerfil: string | null;
  };
}

/**
 * Marcas fuera de la oficina (ADR-066): el jefe revisa las de su gente y RRHH
 * las de todos; RRHH tambien aprueba los cambios de celular. La marca ya
 * cuenta: aceptarla la deja firme, rechazarla la borra (el dia se recalcula).
 */
@Component({
  selector: 'app-marcas-fuera',
  imports: [Avatar, FormsModule, DialogModule, SelectModule, RouterLink, FueraHorario, MapaMarca],
  templateUrl: './marcas-fuera.html',
  styles: `
    .mf-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 600px), 1fr));
      gap: 14px;
    }
    .mf-card {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 16px 18px;
      container-type: inline-size;
    }
    /* La ficha de la marca a la izquierda y el mapa al lado, del mismo alto (ADR-108) */
    .mf-cuerpo {
      display: grid;
      grid-template-columns: minmax(0, 340px) minmax(0, 1fr);
      gap: 14px;
    }
    .mf-ficha {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    @container (max-width: 560px) {
      .mf-cuerpo {
        grid-template-columns: minmax(0, 1fr);
      }
      .mf-mapa {
        height: 260px;
      }
    }
    .mf-fotos {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .mf-foto {
      aspect-ratio: 3 / 4;
      width: 100%;
      object-fit: cover;
      border-radius: 10px;
      background: var(--surface-100, #f1f3f6);
    }
    .mf-foto-vacia {
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 8px;
      font-size: 12px;
    }
    .mf-pie {
      font-size: 11px;
      text-align: center;
      margin-top: 2px;
    }
    .mf-comentario {
      background: var(--surface-100, #f1f3f6);
      border-radius: 10px;
      padding: 8px 12px;
      font-size: 14px;
      line-height: 1.4;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
    .mf-comentario small {
      display: block;
      font-size: 11px;
      font-weight: 700;
      color: var(--color-gx-muted, #57606a);
    }
    .mf-alerta {
      display: inline-flex;
      gap: 6px;
      align-items: center;
      font-size: 12px;
      color: #a35a00;
      background: #fff3e3;
      border-radius: 999px;
      padding: 2px 10px;
    }
    .mf-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .mf-tabs {
      display: flex;
      gap: 6px;
    }
    .mf-tab {
      border: 1px solid var(--surface-300, #d8dde6);
      background: transparent;
      border-radius: 999px;
      padding: 6px 14px;
      cursor: pointer;
      font-size: 13px;
    }
    .mf-tab-sel {
      background: #0b4db5;
      border-color: #0b4db5;
      color: #fff;
    }
    .mf-tabla {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    .mf-tabla th {
      text-align: left;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: var(--text-color-secondary, #5b6478);
      padding: 8px;
      border-bottom: 1px solid var(--surface-300, #d8dde6);
    }
    .mf-tabla td {
      padding: 10px 8px;
      border-bottom: 1px solid var(--surface-200, #e6e9ef);
      vertical-align: top;
    }
    .mf-seccion {
      padding: 16px 18px;
    }
    .mf-agregar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    :host ::ng-deep .mf-select {
      width: 20rem;
      max-width: 100%;
    }
    .mf-si,
    .mf-no {
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      border-radius: 999px;
      padding: 2px 10px;
    }
    .mf-si {
      background: var(--gx-verde-fondo);
      color: var(--gx-verde-texto);
    }
    .mf-no {
      background: var(--pm-caja-gris);
      color: var(--pm-gris-texto);
    }
    .mf-cel {
      display: flex;
      gap: 10px;
      align-items: center;
      padding: 4px 0;
    }
    .mf-cel + .mf-cel {
      border-top: 1px dashed var(--pm-borde-suave);
    }
    .mf-cel-viejo {
      opacity: 0.6;
    }
    .mf-link {
      color: var(--gx-azul);
      font-weight: 700;
      background: none;
      border: 0;
      padding: 0;
      cursor: pointer;
      text-decoration: none;
    }
    .mf-link:hover {
      text-decoration: underline;
    }
    .mf-num {
      display: inline-block;
      min-width: 20px;
      padding: 0 6px;
      border-radius: 999px;
      background: #b3261e;
      color: #fff;
      font-size: 11px;
      text-align: center;
      margin-left: 6px;
    }
  `,
})
export class MarcasFuera implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly ruta = inject(ActivatedRoute);

  readonly estadoMarca = ESTADO_MARCA;
  readonly filtros: Array<{ valor: EstadoMarcaFuera | 'todas'; texto: string }> = [
    { valor: 'por_revisar', texto: 'Por revisar' },
    { valor: 'aceptada', texto: 'Aceptadas' },
    { valor: 'rechazada', texto: 'Rechazadas' },
    { valor: 'todas', texto: 'Todas' },
  ];
  readonly estadoCelular = ESTADO_CELULAR;
  readonly esRrhh = computed(() => this.auth.tiene('marcas.fuera.revisar'));

  readonly pestana = signal<'marcas' | 'horario' | 'celulares'>('marcas');
  /** Las marcas del celular fuera del horario las decide RR.HH. (ADR-107). */
  /** RR.HH. decide por toda la empresa; el jefe directo, por su gente (ADR-132). */
  readonly decideHorario = computed(() => this.auth.tiene('permisos.gestionar') || this.auth.tiene('permisos.aprobar'));
  /** Dias de este mes con marcas fuera del horario sin decidir. */
  readonly porDecidir = signal(0);
  readonly filtro = signal<EstadoMarcaFuera | 'todas'>('por_revisar');
  readonly marcas = signal<MarcaFuera[]>([]);
  readonly personas = signal<PersonaCelularDto[]>([]);
  /** La gente con usuario que todavia no marca desde el celular (para habilitar). */
  readonly otros = signal<Array<{ empleadoId: number; nombre: string; cargo: string | null }>>([]);
  /** Las personas con todos sus celulares a la vista (los viejos van plegados). */
  readonly abiertas = signal<ReadonlySet<number>>(new Set());
  nuevo: number | null = null;
  readonly cargando = signal(false);
  readonly trabajando = signal(false);
  readonly pedidos = computed(
    () =>
      this.personas()
        .flatMap((p) => p.celulares)
        .filter((c) => c.estado === 'pendiente').length,
  );

  /** Rechazo en curso: una marca o un celular. */
  readonly rechazando = signal<
    | { tipo: 'marca'; m: MarcaFuera }
    | { tipo: 'celular'; c: CelularDto; p: PersonaCelularDto }
    | null
  >(null);
  motivo = '';

  async ngOnInit(): Promise<void> {
    const tab = this.ruta.snapshot.queryParamMap.get('tab');
    if (tab === 'celulares' && this.esRrhh()) this.pestana.set('celulares');
    if (tab === 'horario' && this.decideHorario()) this.pestana.set('horario');
    await Promise.all([
      this.cargarMarcas(),
      this.esRrhh() ? this.cargarCelulares() : Promise.resolve(),
      this.decideHorario() && tab !== 'horario' ? this.contarPorDecidir() : Promise.resolve(),
    ]);
  }

  /** El numero de la pestaña "Fuera del horario": lo que falta decidir este mes. */
  private async contarPorDecidir(): Promise<void> {
    try {
      const r = await this.api.get<{ pendientes: number }>('/horas-extra/fuera-horario', {
        mes: mesActual(),
      });
      this.porDecidir.set(r.pendientes);
    } catch {
      this.porDecidir.set(0);
    }
  }

  async cargarMarcas(): Promise<void> {
    this.cargando.set(true);
    try {
      this.marcas.set(await this.api.get<MarcaFuera[]>('/marcas-fuera', { estado: this.filtro() }));
    } catch (e) {
      this.error(e);
    } finally {
      this.cargando.set(false);
    }
  }

  async cargarCelulares(): Promise<void> {
    try {
      const r = await this.api.get<{
        personas: PersonaCelularDto[];
        otros: Array<{ empleadoId: number; nombre: string; cargo: string | null }>;
      }>('/celulares/personas');
      this.personas.set(r.personas);
      this.otros.set(r.otros);
    } catch (e) {
      this.error(e);
    }
  }

  /** Los celulares que cuentan (el activo y los pedidos); el resto, al abrir. */
  celularesDe(p: PersonaCelularDto): CelularDto[] {
    if (this.abiertas().has(p.usuarioId)) return p.celulares;
    const vivos = p.celulares.filter((c) => c.estado === 'activo' || c.estado === 'pendiente');
    return vivos.length ? vivos : p.celulares.slice(0, 1);
  }

  abrir(p: PersonaCelularDto): void {
    this.abiertas.update((s) => new Set([...s, p.usuarioId]));
  }

  async habilitar(empleadoId: number, si: boolean, nombre: string): Promise<void> {
    this.trabajando.set(true);
    try {
      await this.api.post(`/celulares/personas/${empleadoId}/habilitar`, { habilitado: si });
      this.toast.add({
        severity: 'success',
        summary: si ? 'Ya puede marcar desde el celular' : 'Ya no marca desde el celular',
        detail: nombre,
      });
      this.nuevo = null;
      await this.cargarCelulares();
    } catch (e) {
      this.error(e);
    } finally {
      this.trabajando.set(false);
    }
  }

  async agregar(): Promise<void> {
    const o = this.otros().find((x) => x.empleadoId === this.nuevo);
    if (o) await this.habilitar(o.empleadoId, true, o.nombre);
  }

  async filtrar(e: EstadoMarcaFuera | 'todas'): Promise<void> {
    this.filtro.set(e);
    await this.cargarMarcas();
  }

  unir(...partes: Array<string | null | undefined>): string {
    return partes.filter((x) => !!x).join(' · ');
  }

  img(ruta: string | null): string | null {
    return ruta ? `/api/v1${ruta}` : null;
  }

  fecha(f: string): string {
    const [y, m, d] = f.split('-');
    return `${d}/${m}/${y}`;
  }

  cuando(iso: string | null): string {
    if (!iso) return '';
    return new Date(iso).toLocaleString('es-BO', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  async aceptar(m: MarcaFuera): Promise<void> {
    this.trabajando.set(true);
    try {
      await this.api.post(`/marcas-fuera/${m.id}/aceptar`, {});
      this.toast.add({
        severity: 'success',
        summary: 'Marca aceptada',
        detail: `${m.empleado.nombre}, ${this.fecha(m.fecha)} ${m.hora}`,
      });
      await this.cargarMarcas();
    } catch (e) {
      this.error(e);
    } finally {
      this.trabajando.set(false);
    }
  }

  pedirRechazo(
    r: { tipo: 'marca'; m: MarcaFuera } | { tipo: 'celular'; c: CelularDto; p: PersonaCelularDto },
  ): void {
    this.motivo = '';
    this.rechazando.set(r);
  }

  async confirmarRechazo(): Promise<void> {
    const r = this.rechazando();
    if (!r) return;
    if (r.tipo === 'marca' && this.motivo.trim().length < 3) {
      this.toast.add({
        severity: 'warn',
        summary: 'Falta el motivo',
        detail: 'La persona lo va a leer.',
      });
      return;
    }
    this.trabajando.set(true);
    try {
      if (r.tipo === 'marca') {
        await this.api.post(`/marcas-fuera/${r.m.id}/rechazar`, { motivo: this.motivo.trim() });
        this.toast.add({
          severity: 'info',
          summary: 'Marca rechazada',
          detail: 'Se borró de la asistencia de ese día.',
        });
        await this.cargarMarcas();
      } else {
        await this.api.post(`/celulares/${r.c.id}/rechazar`, {
          motivo: this.motivo.trim() || undefined,
        });
        this.toast.add({
          severity: 'info',
          summary: r.c.estado === 'activo' ? 'Celular dado de baja' : 'Pedido rechazado',
        });
        await this.cargarCelulares();
      }
      this.rechazando.set(null);
    } catch (e) {
      this.error(e);
    } finally {
      this.trabajando.set(false);
    }
  }

  async aprobarCelular(c: CelularDto, p: PersonaCelularDto): Promise<void> {
    this.trabajando.set(true);
    try {
      await this.api.post(`/celulares/${c.id}/aprobar`, {});
      this.toast.add({
        severity: 'success',
        summary: 'Celular aprobado',
        detail: `${p.nombre} ya marca desde ${c.nombre ?? 'el celular nuevo'}.`,
      });
      await this.cargarCelulares();
    } catch (e) {
      this.error(e);
    } finally {
      this.trabajando.set(false);
    }
  }

  private error(e: unknown): void {
    const msg = e instanceof HttpErrorResponse ? (e.error?.message ?? e.message) : String(e);
    this.toast.add({
      severity: 'error',
      summary: 'No se pudo',
      detail: Array.isArray(msg) ? msg.join(' ') : msg,
    });
  }
}
