import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';

type Estado = 'solicitado' | 'aprobado' | 'pagado' | 'descontado' | 'rechazado' | 'cancelado' | 'anulado';

interface Adelanto {
  id: number;
  empleado: { id: number; nombre: string; area: string | null; sucursal: string };
  monto: number;
  /** 1 = adelanto; 2 o mas = prestamo en cuotas mensuales (ADR-062). */
  cuotas: number;
  cuota: number;
  ultima: number;
  motivo: string;
  estado: Estado;
  estadoTexto: string;
  creado: string;
  resueltoPor: string | null;
  resueltoEn: string | null;
  rechazoMotivo: string | null;
  devuelto: number;
  pagadoEn: string | null;
  descontadoEn: string | null;
  erp: { documento: string | null; estado: string | null; envio: 'pendiente' | 'error' | 'enviado'; error: string | null } | null;
}

interface FilaRrhh extends Adelanto {
  debe: number;
  limite: 'dentro' | 'pasa' | null;
  motivoLimite: string | null;
  /** Solo para el admin. */
  tope?: number;
  disponible?: number;
}

interface Limite {
  puede: boolean;
  motivo: string | null;
  desde: string | null;
  disponible: number;
  debe: number;
  enTramite: number;
}

interface Mio {
  puedePedir: boolean;
  /** 1 si solo puede pedir adelantos. */
  cuotasMaximas: number;
  /** Solo prestamos: no puede pedir un adelanto de una cuota. */
  soloPrestamos: boolean;
  limite: Limite | null;
  adelantos: Adelanto[];
  sinEmpleado: boolean;
}

/** Como dice el ERP el estado del Employee Advance, en palabras. */
const ESTADO_ERP: Record<string, string> = {
  Unpaid: 'sin pagar',
  'Partially Paid': 'pagado en parte',
  Paid: 'pagado',
  Returned: 'descontado',
  Claimed: 'rendido',
  'Partly Claimed and Returned': 'rendido y descontado',
  Cancelled: 'anulado',
  Borrado: 'ya no está',
};

/**
 * Adelantos de sueldo (fase 7b, ADR-059). La persona pide hasta lo que puede
 * deber; RRHH aprueba o rechaza, y el admin mira. Con el ERP, lo aprobado va
 * alla para que Finanzas lo pague; sin el, RRHH marca el pago y el descuento.
 */
@Component({
  selector: 'app-adelantos',
  imports: [DatePipe, FormsModule, ButtonModule, DialogModule, InputNumberModule, InputTextModule, SelectModule, SelectButtonModule],
  templateUrl: './adelantos.html',
})
export class Adelantos implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  readonly puedeVer = this.auth.tiene('adelantos.ver') || this.auth.tiene('adelantos.aprobar');
  readonly puedeAprobar = this.auth.tiene('adelantos.aprobar');
  /** El admin ve tambien el tope y lo que puede pedir cada uno. */
  readonly conNumeros = this.auth.tiene('sueldos.ver');

  readonly mio = signal<Mio | null>(null);
  readonly lista = signal<FilaRrhh[] | null>(null);
  readonly cargando = signal(true);
  readonly cargandoLista = signal(false);
  readonly filtro = signal<'solicitado' | 'todos'>('solicitado');
  readonly opcionesFiltro = [
    { label: 'Por aprobar', value: 'solicitado' },
    { label: 'Todos', value: 'todos' },
  ];

  readonly monto = signal<number | null>(null);
  readonly cuotas = signal(1);
  readonly motivo = signal('');

  /** 1 = adelanto (se descuenta entero en la planilla del mes); 2 o mas = prestamo. */
  readonly opcionesCuotas = computed(() => {
    const m = this.mio();
    const max = m?.cuotasMaximas ?? 1;
    const desde = m?.soloPrestamos ? 2 : 1;
    return Array.from({ length: Math.max(0, max - desde + 1) }, (_, i) => i + desde).map((n) => ({
      value: n,
      label: n === 1 ? 'Una vez (adelanto)' : `${n} cuotas mensuales`,
    }));
  });

  /** La cuota de cada mes, para mostrarla antes de pedir. */
  readonly planCuotas = computed(() => {
    const m = this.monto();
    const n = this.cuotas();
    if (!m || m <= 0 || n <= 1) return null;
    const cuota = Math.round((m / n) * 100) / 100;
    return { cuota, ultima: Math.round((m - cuota * (n - 1)) * 100) / 100 };
  });
  readonly enviando = signal(false);

  readonly aprobando = signal<FilaRrhh | null>(null);
  readonly rechazando = signal<FilaRrhh | null>(null);
  readonly motivoRechazo = signal('');
  readonly trabajando = signal(false);

  readonly pasaElTope = computed(() => {
    const l = this.mio()?.limite;
    const m = this.monto();
    return !!l && m !== null && m > l.disponible;
  });

  async ngOnInit(): Promise<void> {
    try {
      this.mio.set(await this.api.get<Mio>('/adelantos/mio'));
      if (this.mio()?.soloPrestamos) this.cuotas.set(2);
    } catch (e) {
      this.error('No se pudo cargar tus adelantos', e);
    } finally {
      this.cargando.set(false);
    }
    if (this.puedeVer) await this.cargarLista();
  }

  async cargarLista(): Promise<void> {
    this.cargandoLista.set(true);
    try {
      const estado = this.filtro() === 'solicitado' ? 'solicitado' : undefined;
      this.lista.set(await this.api.get<FilaRrhh[]>('/adelantos', { estado }));
    } catch (e) {
      this.error('No se pudo cargar las solicitudes', e);
    } finally {
      this.cargandoLista.set(false);
    }
  }

  cambiarFiltro(valor: 'solicitado' | 'todos' | null): void {
    if (!valor) return;
    this.filtro.set(valor);
    void this.cargarLista();
  }

  async pedir(): Promise<void> {
    const monto = this.monto();
    if (!monto || monto <= 0) return this.aviso('Escribe cuánto necesitas');
    if (this.motivo().trim().length < 3) return this.aviso('Escribe el motivo');
    this.enviando.set(true);
    try {
      await this.api.post('/adelantos', { monto, cuotas: this.cuotas(), motivo: this.motivo().trim() });
      this.toast.add({ severity: 'success', summary: this.cuotas() > 1 ? 'Préstamo pedido' : 'Adelanto pedido', detail: 'RRHH lo va a revisar' });
      this.monto.set(null);
      this.cuotas.set(this.mio()?.soloPrestamos ? 2 : 1);
      this.motivo.set('');
      this.mio.set(await this.api.get<Mio>('/adelantos/mio'));
      if (this.puedeVer) await this.cargarLista();
    } catch (e) {
      this.error('No se pudo pedir', e);
    } finally {
      this.enviando.set(false);
    }
  }

  async cancelar(a: Adelanto): Promise<void> {
    try {
      await this.api.post(`/adelantos/${a.id}/cancelar`, {});
      this.toast.add({ severity: 'success', summary: 'Pedido cancelado' });
      this.mio.set(await this.api.get<Mio>('/adelantos/mio'));
      if (this.puedeVer) await this.cargarLista();
    } catch (e) {
      this.error('No se pudo cancelar', e);
    }
  }

  async aprobar(): Promise<void> {
    const a = this.aprobando();
    if (!a) return;
    this.trabajando.set(true);
    try {
      await this.api.post(`/adelantos/${a.id}/aprobar`, {});
      this.toast.add({ severity: 'success', summary: 'Adelanto aprobado', detail: a.empleado.nombre });
      this.aprobando.set(null);
      await this.cargarLista();
    } catch (e) {
      this.error('No se pudo aprobar', e);
    } finally {
      this.trabajando.set(false);
    }
  }

  abrirRechazo(a: FilaRrhh): void {
    this.motivoRechazo.set('');
    this.rechazando.set(a);
  }

  async rechazar(): Promise<void> {
    const a = this.rechazando();
    if (!a) return;
    if (this.motivoRechazo().trim().length < 3) return this.aviso('Escribe por qué se rechaza');
    this.trabajando.set(true);
    try {
      await this.api.post(`/adelantos/${a.id}/rechazar`, { motivo: this.motivoRechazo().trim() });
      this.toast.add({ severity: 'success', summary: 'Adelanto rechazado', detail: a.empleado.nombre });
      this.rechazando.set(null);
      await this.cargarLista();
    } catch (e) {
      this.error('No se pudo rechazar', e);
    } finally {
      this.trabajando.set(false);
    }
  }

  async marcar(a: FilaRrhh, estado: 'pagado' | 'descontado'): Promise<void> {
    try {
      await this.api.post(`/adelantos/${a.id}/marcar`, { estado });
      this.toast.add({ severity: 'success', summary: estado === 'pagado' ? 'Marcado como pagado' : 'Marcado como descontado' });
      await this.cargarLista();
    } catch (e) {
      this.error('No se pudo marcar', e);
    }
  }

  /** Sin ERP (o si el ERP no lo acepto), RRHH marca a mano. */
  manual(a: Adelanto): boolean {
    return !a.erp || (a.erp.envio === 'error' && !a.erp.documento);
  }

  textoErp(a: Adelanto): string {
    if (!a.erp) return ['aprobado', 'pagado', 'descontado'].includes(a.estado) ? 'Solo en la app' : '—';
    if (a.erp.documento) return `${a.erp.documento} · ${ESTADO_ERP[a.erp.estado ?? ''] ?? a.erp.estado ?? ''}`;
    if (a.erp.envio === 'error') return 'El ERP no lo aceptó';
    return 'En cola para el ERP';
  }

  /** "en 6 cuotas de Bs 500,00" para un prestamo; nada para un adelanto. */
  textoCuotas(a: Adelanto): string {
    if (a.cuotas <= 1) return '';
    return `en ${a.cuotas} cuotas de ${this.bs(a.cuota)}${a.ultima !== a.cuota ? ` (la última ${this.bs(a.ultima)})` : ''}`;
  }

  fecha(iso: string): string {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  bs(n: number): string {
    return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  private aviso(texto: string): void {
    this.toast.add({ severity: 'warn', summary: texto });
  }

  private error(titulo: string, e: unknown): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}
