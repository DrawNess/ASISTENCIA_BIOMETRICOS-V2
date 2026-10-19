import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { mesLargo } from '../permisos/permiso-vista';
import { horasTexto, type HoraExtraDto } from '../permisos/hora-extra-vista';
import { HorasExtraConfig } from '../configuracion/horas-extra-config';
import { Avatar } from '../../core/avatar';

type Estado = 'pendiente' | 'enviado' | 'error' | 'anulado' | 'fuera';

/** Un anticipo o prestamo que no se esta cobrando en el mes (ADR-064). */
interface AvisoCobro {
  tipo: 'sin_mandar' | 'fuera';
  mes: string;
  empleadoId: number;
  nombre: string;
  adelantoId: number;
  cuotas: number;
  numero: number;
  monto: number;
  boleta: string | null;
  documento: string | null;
}

interface Envio {
  estado: Estado;
  documento: string | null;
  enviado?: number | null;
  error: string | null;
  mes?: string;
}

interface Concepto {
  calculados: number;
  ajuste: number | null;
  final: number;
  envio: Envio | null;
}

interface SancionDia {
  fecha: string;
  tipo: 'atraso' | 'inasistencia_medio' | 'inasistencia_dia' | 'revisar' | 'sin_datos';
  minutos?: number;
}

interface Persona {
  empleadoId: number;
  nombre: string;
  pin: string;
  sucursal: string;
  area: string | null;
  /** Para la tarjeta del directorio (2026-10-19). */
  cargo?: string | null;
  fotoUrl?: string | null;
  erpEmpleado: string | null;
  sinMarcas: boolean;
  sancion: {
    minutosAtraso: number;
    diasConAtraso: number;
    sancionAtrasos: number;
    inasistenciasMedioDia: number;
    inasistenciasDia: number;
    sancionInasistencias: number;
    paraRevisar: number;
    dias: SancionDia[];
  };
  atrasos: Concepto;
  inasistencias: Concepto;
  motivoAjuste: string | null;
  /** Adelantos (cuotas 1) y prestamos (la cuota de este mes, ADR-062). */
  adelantos: Array<{ id: number; documentoErp: string; cuotas: number; numero: number; pendiente: number; envio: Envio | null }>;
  /** Horas extra del mes (ADR-070): aprobadas (van a la planilla), las que esperan a RRHH, y como fue el envio del mes al ERP. */
  horasExtra: { aprobadas: number; ponderadas: number; dias: number; pendientes: number; envio: Envio | null };
  /** Permisos sin goce del mes: la planilla del ERP no los resta sola. */
  /** Permisos sin goce y suspensiones del ERP, contados como la planilla (mes de 30, ADR-068). */
  sinGoce: Array<{ desde: string; hasta: string; dias: number; tipo: 'permiso' | 'suspension' }>;
  diasSinGoce: number;
  diasPagados: number;
  /** La boleta del mes en el ERP, si ya se armo, con lo que ella resto. */
  boleta: { nombre: string; confirmada: boolean; diasPagados: number | null; diasSinGoce: number | null } | null;
  /** Solo para el admin. */
  montos: { atrasos: number; inasistencias: number; sueldo: number } | null;
}

interface Mes {
  mes: string;
  /** Lo pagado que no se esta cobrando (ADR-064). */
  avisos: AvisoCobro[];
  desde: string;
  hasta: string;
  ultimo: string;
  completo: boolean;
  conErp: boolean;
  /** Lo que no se pudo leer del ERP (las boletas, las suspensiones): sin eso no se manda (ADR-068). */
  sinLeer: string[];
  componentes: { atrasos: string; inasistencias: string; adelanto: string; prestamo: string };
  personas: Persona[];
}

const TIPO_DIA: Record<SancionDia['tipo'], string> = {
  atraso: 'Atraso',
  inasistencia_medio: 'Medio día de inasistencia (más de 30 min tarde)',
  inasistencia_dia: 'Inasistencia (no vino)',
  revisar: 'Para revisar: marcas incompletas',
  sin_datos: 'Para revisar: nadie de la sucursal marcó ese día (¿el equipo?)',
};

/**
 * Descuentos del mes (ADR-061): las sanciones del articulo 45 de cada persona
 * (atrasos e inasistencias) y los adelantos pagados por descontar. RRHH los
 * revisa, los ajusta con motivo y los manda a la planilla del ERP.
 */
@Component({
  selector: 'app-descuentos',
  imports: [FormsModule, RouterLink, ButtonModule, CheckboxModule, DialogModule, InputNumberModule, InputTextModule, HorasExtraConfig, Avatar],
  templateUrl: './descuentos.html',
})
export class Descuentos implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  /** El admin ve tambien los montos (salen del sueldo). */
  readonly conMontos = this.auth.tiene('sueldos.ver');
  readonly tipoDia = TIPO_DIA;
  readonly horasTexto = horasTexto;

  // ---- horas extra (ADR-070): se aprueban aca mismo, sin cambiar de pantalla ----
  readonly apruebaHoras = this.auth.tiene('permisos.gestionar');
  readonly puedeReglas = this.auth.tiene('horas_extra.reglas');
  readonly reglasAbiertas = signal(false);
  readonly revisandoHoras = signal<Persona | null>(null);
  readonly pendientesHoras = signal<HoraExtraDto[]>([]);
  readonly cargandoHoras = signal(false);
  readonly rechazandoHoraId = signal<number | null>(null);
  readonly motivoHora = signal('');

  private readonly ruta = inject(ActivatedRoute);
  // Desde un aviso de la campana se llega con ?mes=AAAA-MM.
  readonly mes = signal(/^\d{4}-\d{2}$/.test(this.ruta.snapshot.queryParamMap.get('mes') ?? '') ? this.ruta.snapshot.queryParamMap.get('mes')! : mesActual());
  readonly sinMandar = computed(() => (this.datos()?.avisos ?? []).filter((a) => a.tipo === 'sin_mandar'));
  readonly fuera = computed(() => (this.datos()?.avisos ?? []).filter((a) => a.tipo === 'fuera'));
  readonly datos = signal<Mes | null>(null);
  readonly cargando = signal(false);
  readonly soloConDescuento = signal(true);
  readonly abierta = signal<number | null>(null);
  /** El buscador del directorio (nombre, cargo, área o sucursal). */
  readonly busqueda = signal('');
  /** La persona abierta en el detalle (el modal del directorio). */
  readonly detalle = signal<Persona | null>(null);

  readonly ajustando = signal<Persona | null>(null);
  readonly diasAtrasos = signal<number | null>(null);
  readonly diasInasistencias = signal<number | null>(null);
  readonly motivo = signal('');
  readonly confirmando = signal(false);
  readonly trabajando = signal(false);

  readonly titulo = computed(() => {
    const [a, m] = this.mes().split('-').map(Number) as [number, number];
    return mesLargo(a, m - 1);
  });

  readonly filas = computed(() => {
    const d = this.datos();
    if (!d) return [];
    const q = this.busqueda().trim().toLowerCase();
    const base = this.soloConDescuento() ? d.personas.filter((p) => this.tieneAlgo(p)) : d.personas;
    if (!q) return base;
    return base.filter((p) => [p.nombre, p.cargo, p.area, p.sucursal, p.pin].some((x) => (x ?? '').toLowerCase().includes(q)));
  });

  // ---------- el directorio y el detalle (2026-10-19) ----------

  abrirDetalle(p: Persona): void {
    this.detalle.set(p);
  }

  /** "JHAMMIL NESTOR" → "Jhammil Nestor". */
  nombreBonito(p: Persona): string {
    return p.nombre
      .split(/\s+/)
      .map((x) => (x === x.toUpperCase() ? x.charAt(0) + x.slice(1).toLocaleLowerCase('es') : x))
      .join(' ');
  }

  /** "Cajero · Comercial · LPZ". */
  subtituloDe(p: Persona): string {
    return [p.cargo, p.area, p.sucursal].filter(Boolean).join(' · ');
  }

  seDescuenta(p: Persona): number {
    return p.atrasos.final + p.inasistencias.final;
  }

  totalAdelantos(p: Persona): number {
    return Math.round(p.adelantos.reduce((s, a) => s + a.pendiente, 0) * 100) / 100;
  }

  /** El estado en el ERP para la tarjeta: un punto con texto. */
  estadoErp(p: Persona): { texto: string; clase: string } {
    if (!this.mandable(p)) return { texto: 'Nada que mandar', clase: '' };
    if (!p.erpEmpleado) return { texto: 'Sin emparejar con el ERP', clase: 'dc-estado-malo' };
    const envios = this.enviosDe(p);
    const conError = envios.some((e) => e.envio.estado === 'error');
    const fuera = envios.some((e) => e.envio.estado === 'fuera');
    const enviados = envios.filter((e) => e.envio.estado === 'enviado').length;
    if (conError) return { texto: 'Con error al mandar', clase: 'dc-estado-malo' };
    if (fuera) return { texto: 'Algo quedó fuera de la boleta', clase: 'dc-estado-aviso' };
    if (envios.length > 0 && enviados === envios.length) return { texto: p.boleta?.confirmada ? 'En la boleta, confirmada' : 'En la planilla del ERP', clase: 'dc-estado-ok' };
    if (enviados > 0) return { texto: `${enviados} de ${envios.length} en el ERP`, clase: 'dc-estado-aviso' };
    if (p.boleta?.confirmada) return { texto: 'Boleta confirmada: ya no entra', clase: 'dc-estado-malo' };
    return { texto: 'Por mandar a la planilla', clase: '' };
  }

  /** Cada concepto con su envío, para el detalle. */
  enviosDe(p: Persona): Array<{ concepto: string; envio: Envio; detalle: string }> {
    const lista: Array<{ concepto: string; envio: Envio; detalle: string }> = [];
    if (p.atrasos.envio && p.atrasos.envio.estado !== 'pendiente') lista.push({ concepto: 'Atrasos', envio: p.atrasos.envio, detalle: this.textoEnvio(p.atrasos.envio) });
    if (p.inasistencias.envio && p.inasistencias.envio.estado !== 'pendiente') lista.push({ concepto: 'Inasistencias', envio: p.inasistencias.envio, detalle: this.textoEnvio(p.inasistencias.envio) });
    for (const a of p.adelantos) {
      if (a.envio) lista.push({ concepto: a.cuotas > 1 ? `Préstamo, cuota ${a.numero} de ${a.cuotas}` : 'Anticipo', envio: a.envio, detalle: this.textoEnvio(a.envio) + (a.envio.mes && a.envio.mes !== this.mes() ? ` (${a.envio.mes})` : '') });
    }
    if (p.horasExtra.envio && p.horasExtra.envio.estado !== 'pendiente') lista.push({ concepto: 'Horas extra', envio: p.horasExtra.envio, detalle: this.etiquetaHoras(p.horasExtra.envio) + (p.horasExtra.envio.enviado ? ` (${horasTexto(p.horasExtra.envio.enviado)})` : '') });
    return lista;
  }

  claseEnvioPunto(e: Envio): string {
    if (e.estado === 'enviado') return e.error ? 'dc-envio-aviso' : 'dc-envio-ok';
    if (e.estado === 'error') return 'dc-envio-malo';
    if (e.estado === 'fuera') return 'dc-envio-aviso';
    return '';
  }

  readonly totales = computed(() => {
    const ps = this.datos()?.personas ?? [];
    const conSancion = ps.filter((p) => p.atrasos.final + p.inasistencias.final > 0);
    const adelantos = ps.flatMap((p) => p.adelantos);
    return {
      personas: conSancion.length,
      dias: conSancion.reduce((s, p) => s + p.atrasos.final + p.inasistencias.final, 0),
      adelantos: Math.round(adelantos.reduce((s, a) => s + a.pendiente, 0) * 100) / 100,
      enErp: ps.reduce(
        (s, p) =>
          s + [p.atrasos.envio, p.inasistencias.envio, ...p.adelantos.map((a) => a.envio), p.horasExtra.envio].filter((e) => e?.estado === 'enviado').length,
        0,
      ),
      revisar: ps.reduce((s, p) => s + p.sancion.paraRevisar, 0),
      sinMarcas: ps.filter((p) => p.sinMarcas).length,
      horasExtra: Math.round(ps.reduce((s, p) => s + p.horasExtra.aprobadas, 0) * 100) / 100,
      horasPendientes: ps.reduce((s, p) => s + p.horasExtra.pendientes, 0),
      personasConHoras: ps.filter((p) => p.horasExtra.aprobadas > 0).length,
    };
  });

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.datos.set(await this.api.get<Mes>(`/descuentos/${this.mes()}`));
      // El detalle abierto sigue apuntando a la persona ya recalculada
      const abierto = this.detalle();
      if (abierto) this.detalle.set(this.datos()?.personas.find((x) => x.empleadoId === abierto.empleadoId) ?? null);
    } catch (e) {
      this.datos.set(null);
      this.error('No se pudo calcular el mes', e);
    } finally {
      this.cargando.set(false);
    }
  }

  moverMes(delta: number): void {
    const [a, m] = this.mes().split('-').map(Number) as [number, number];
    const d = new Date(a, m - 1 + delta, 1);
    this.mes.set(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    this.abierta.set(null);
    void this.cargar();
  }

  esMesActual(): boolean {
    return this.mes() >= mesActual();
  }

  tieneAlgo(p: Persona): boolean {
    return (
      p.atrasos.final + p.inasistencias.final > 0 ||
      p.adelantos.length > 0 ||
      p.sancion.paraRevisar > 0 ||
      p.sinMarcas ||
      !!p.motivoAjuste ||
      p.sinGoce.length > 0 ||
      p.horasExtra.aprobadas > 0 ||
      p.horasExtra.pendientes > 0
    );
  }

  /** Las horas extra de una persona que esperan a RRHH, para aprobarlas o rechazarlas aca. */
  async abrirHoras(p: Persona, e?: Event): Promise<void> {
    e?.stopPropagation();
    this.revisandoHoras.set(p);
    this.rechazandoHoraId.set(null);
    this.motivoHora.set('');
    this.cargandoHoras.set(true);
    try {
      const lista = await this.api.get<HoraExtraDto[]>('/horas-extra/bandeja', { mes: this.mes(), estado: 'solicitada' });
      this.pendientesHoras.set(lista.filter((h) => h.empleadoId === p.empleadoId));
    } catch (err) {
      this.pendientesHoras.set([]);
      this.error('No se pudieron leer las horas extra', err);
    } finally {
      this.cargandoHoras.set(false);
    }
  }

  async aprobarHora(h: HoraExtraDto): Promise<void> {
    this.trabajando.set(true);
    try {
      await this.api.post(`/horas-extra/${h.id}/aprobar`, {});
      this.toast.add({ severity: 'success', summary: 'Horas extra aprobadas', detail: `${h.empleado.nombre} · ${horasTexto(h.horasPedidas)}` });
      await this.refrescarHoras();
    } catch (err) {
      this.error('No se pudo aprobar', err);
    } finally {
      this.trabajando.set(false);
    }
  }

  async rechazarHora(h: HoraExtraDto): Promise<void> {
    if (this.motivoHora().trim().length < 3) {
      this.toast.add({ severity: 'warn', summary: 'Escribe por qué se rechaza' });
      return;
    }
    this.trabajando.set(true);
    try {
      await this.api.post(`/horas-extra/${h.id}/rechazar`, { motivo: this.motivoHora().trim() });
      this.toast.add({ severity: 'success', summary: 'Rechazado', detail: h.empleado.nombre });
      this.rechazandoHoraId.set(null);
      this.motivoHora.set('');
      await this.refrescarHoras();
    } catch (err) {
      this.error('No se pudo rechazar', err);
    } finally {
      this.trabajando.set(false);
    }
  }

  private async refrescarHoras(): Promise<void> {
    const p = this.revisandoHoras();
    await this.cargar();
    if (!p) return;
    const actual = this.datos()?.personas.find((x) => x.empleadoId === p.empleadoId) ?? null;
    this.revisandoHoras.set(actual);
    if (actual) await this.abrirHoras(actual);
  }

  abrirAjuste(p: Persona): void {
    this.diasAtrasos.set(p.atrasos.final);
    this.diasInasistencias.set(p.inasistencias.final);
    this.motivo.set(p.motivoAjuste ?? '');
    this.ajustando.set(p);
  }

  async guardarAjuste(volverAlCalculo = false): Promise<void> {
    const p = this.ajustando();
    if (!p) return;
    if (this.motivo().trim().length < 3) {
      this.toast.add({ severity: 'warn', summary: 'Escribe por qué cambia' });
      return;
    }
    this.trabajando.set(true);
    try {
      await this.api.put(`/descuentos/${this.mes()}/${p.empleadoId}`, {
        diasAtrasos: volverAlCalculo ? null : this.diasAtrasos(),
        diasInasistencias: volverAlCalculo ? null : this.diasInasistencias(),
        motivo: this.motivo().trim(),
      });
      this.ajustando.set(null);
      this.toast.add({ severity: 'success', summary: volverAlCalculo ? 'Vuelve a lo calculado' : 'Ajuste guardado', detail: p.nombre });
      await this.cargar();
    } catch (e) {
      this.error('No se pudo guardar', e);
    } finally {
      this.trabajando.set(false);
    }
  }

  async mandar(): Promise<void> {
    this.trabajando.set(true);
    try {
      const r = await this.api.post<{
        mandados: number;
        horas: number;
        iguales: number;
        anulados: number;
        errores: Array<{ nombre: string; concepto: string; error: string }>;
      }>(`/descuentos/${this.mes()}/mandar`, {});
      this.confirmando.set(false);
      const descuentos = r.mandados - (r.horas ?? 0);
      this.toast.add({
        severity: r.errores.length ? 'warn' : 'success',
        summary: `${r.mandados} ${r.mandados === 1 ? 'concepto mandado' : 'conceptos mandados'} a la planilla del ERP`,
        detail: [
          r.horas ? `${descuentos} de descuentos y ${r.horas} de horas extra` : '',
          r.iguales ? `${r.iguales} ya estaban` : '',
          r.anulados ? `${r.anulados} reemplazados` : '',
          r.errores.length ? `${r.errores.length} con error: ${r.errores[0]!.nombre} (${r.errores[0]!.error})` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        life: 8000,
      });
      await this.cargar();
    } catch (e) {
      this.error('No se pudo mandar', e);
    } finally {
      this.trabajando.set(false);
    }
  }

  diasSinGoce(p: Persona): number {
    return p.diasSinGoce;
  }

  rangosSinGoce(p: Persona): string {
    return p.sinGoce
      .map((x) => (x.desde === x.hasta ? this.fecha(x.desde).slice(0, 5) : `${this.fecha(x.desde).slice(0, 5)} al ${this.fecha(x.hasta).slice(0, 5)}`) + (x.tipo === 'suspension' ? ' suspensión' : ''))
      .join(', ');
  }

  /** Si la boleta del ERP resto otros dias sin goce que los de la app (ADR-068). */
  boletaNoCoincide(p: Persona): boolean {
    return p.boleta?.diasSinGoce !== null && p.boleta?.diasSinGoce !== undefined && Math.abs(p.boleta.diasSinGoce - p.diasSinGoce) > 0.001;
  }

  /** "¿Qué es esta pantalla?": las reglas en detalle, plegadas. */
  readonly explicar = signal(false);

  /** Si la persona tiene algo que mandar a su boleta este mes. */
  mandable(p: Persona): boolean {
    return p.atrasos.final + p.inasistencias.final > 0 || p.adelantos.length > 0 || p.horasExtra.aprobadas > 0;
  }

  /** La pildora de cada concepto en la columna del ERP. */
  claseEnvio(e: Envio): string {
    if (e.estado === 'enviado') return e.error ? 'vc-pill-amarillo' : 'vc-pill-verde';
    if (e.estado === 'error') return 'vc-pill-rojo';
    if (e.estado === 'fuera') return 'vc-pill-amarillo';
    return 'vc-pill-gris';
  }

  /** La pildora de las horas extra del mes: el ERP las guarda aunque le falte el sueldo de la persona (ADR-070). */
  etiquetaHoras(e: Envio): string {
    if (e.estado === 'enviado') return e.error ? 'en el ERP, le falta el sueldo' : 'en la boleta';
    return this.etiquetaEnvio(e);
  }

  etiquetaEnvio(e: Envio): string {
    if (e.estado === 'enviado') return e.error ? 'en la boleta, no se pudo cambiar' : 'en la boleta';
    if (e.estado === 'error') return 'error al mandar';
    if (e.estado === 'anulado') return 'anulado';
    if (e.estado === 'fuera') return 'quedó fuera de la boleta';
    return 'por mandar';
  }

  textoEnvio(e: Envio | null): string {
    if (!e) return '';
    if (e.estado === 'enviado') return `${e.documento ?? 'En el ERP'}${e.error ? ' · no se pudo cambiar' : ''}`;
    if (e.estado === 'error') return 'Error';
    if (e.estado === 'anulado') return 'Anulado';
    if (e.estado === 'fuera') return 'Quedó fuera de la boleta';
    return '';
  }

  dias(n: number): string {
    return n.toLocaleString('es-BO', { maximumFractionDigits: 1 });
  }

  /** "Cuota 2 de 6 del préstamo" o "el anticipo". */
  queCobra(a: AvisoCobro): string {
    return a.cuotas > 1 ? `cuota ${a.numero} de ${a.cuotas} del préstamo` : 'el anticipo';
  }

  bs(n: number): string {
    return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  fecha(iso: string): string {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  private error(titulo: string, e: unknown): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}

function mesActual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
