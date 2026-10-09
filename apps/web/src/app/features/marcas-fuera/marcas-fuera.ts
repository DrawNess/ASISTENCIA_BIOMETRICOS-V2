import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';

type EstadoMarca = 'por_revisar' | 'aceptada' | 'rechazada';
type EstadoCelular = 'activo' | 'inactivo' | 'pendiente' | 'rechazado' | 'revocado';

/** GET /marcas-fuera: una marca hecha desde el celular, fuera de la oficina (ADR-066). */
interface MarcaFuera {
  id: number;
  fecha: string;
  hora: string;
  latitud: number;
  longitud: number;
  precisionM: number;
  mapa: string;
  alertas: Array<{ codigo: string; texto: string }>;
  estado: EstadoMarca;
  foto: string | null;
  fotoBorrada: boolean;
  revisadoPor: string | null;
  revisadoEn: string | null;
  motivoRechazo: string | null;
  empleado: {
    id: number;
    nombre: string;
    cargo: string | null;
    area: string | null;
    sucursal: string;
    fotoPerfil: string | null;
  };
  celular: string | null;
}

/** GET /celulares: los celulares desde los que se marca. */
interface Celular {
  id: number;
  estado: EstadoCelular;
  nombre: string | null;
  plataforma: string | null;
  versionApp: string | null;
  motivo: string | null;
  creado: string;
  ultimoUso: string | null;
  resueltoPor: string | null;
  resueltoEn: string | null;
  usuario: { id: number; nombre: string; empleadoId: number | null };
}

const ESTADO_MARCA: Record<EstadoMarca, string> = {
  por_revisar: 'Por revisar',
  aceptada: 'Aceptada',
  rechazada: 'Rechazada',
};
const ESTADO_CELULAR: Record<EstadoCelular, string> = {
  activo: 'Marca desde este',
  inactivo: 'Solo entra a la app',
  pendiente: 'Pide marcar desde este',
  rechazado: 'Rechazado',
  revocado: 'Dado de baja',
};

/**
 * Marcas fuera de la oficina (ADR-066): el jefe revisa las de su gente y RRHH
 * las de todos; RRHH tambien aprueba los cambios de celular. La marca ya
 * cuenta: aceptarla la deja firme, rechazarla la borra (el dia se recalcula).
 */
@Component({
  selector: 'app-marcas-fuera',
  imports: [FormsModule, DialogModule],
  templateUrl: './marcas-fuera.html',
  styles: `
    .mf-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
      gap: 14px;
    }
    .mf-card {
      display: flex;
      flex-direction: column;
      gap: 10px;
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
  readonly filtros: Array<{ valor: EstadoMarca | 'todas'; texto: string }> = [
    { valor: 'por_revisar', texto: 'Por revisar' },
    { valor: 'aceptada', texto: 'Aceptadas' },
    { valor: 'rechazada', texto: 'Rechazadas' },
    { valor: 'todas', texto: 'Todas' },
  ];
  readonly estadoCelular = ESTADO_CELULAR;
  readonly esRrhh = computed(() => this.auth.tiene('marcas.fuera.revisar'));

  readonly pestana = signal<'marcas' | 'celulares'>('marcas');
  readonly filtro = signal<EstadoMarca | 'todas'>('por_revisar');
  readonly marcas = signal<MarcaFuera[]>([]);
  readonly celulares = signal<Celular[]>([]);
  readonly cargando = signal(false);
  readonly trabajando = signal(false);
  readonly pedidos = computed(
    () => this.celulares().filter((c) => c.estado === 'pendiente').length,
  );

  /** Rechazo en curso: una marca o un celular. */
  readonly rechazando = signal<
    { tipo: 'marca'; m: MarcaFuera } | { tipo: 'celular'; c: Celular } | null
  >(null);
  motivo = '';

  async ngOnInit(): Promise<void> {
    if (this.ruta.snapshot.queryParamMap.get('tab') === 'celulares' && this.esRrhh())
      this.pestana.set('celulares');
    await Promise.all([
      this.cargarMarcas(),
      this.esRrhh() ? this.cargarCelulares() : Promise.resolve(),
    ]);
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
      this.celulares.set(await this.api.get<Celular[]>('/celulares'));
    } catch (e) {
      this.error(e);
    }
  }

  async filtrar(e: EstadoMarca | 'todas'): Promise<void> {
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

  pedirRechazo(r: { tipo: 'marca'; m: MarcaFuera } | { tipo: 'celular'; c: Celular }): void {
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

  async aprobarCelular(c: Celular): Promise<void> {
    this.trabajando.set(true);
    try {
      await this.api.post(`/celulares/${c.id}/aprobar`, {});
      this.toast.add({
        severity: 'success',
        summary: 'Celular aprobado',
        detail: `${c.usuario.nombre} ya marca desde ${c.nombre ?? 'el celular nuevo'}.`,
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
