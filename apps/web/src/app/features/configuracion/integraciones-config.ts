import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { ApiService } from '../../core/api.service';
import { AjustesErpService } from '../../core/ajustes-erp.service';
import { LlavesIntegracion } from './llaves-integracion';

interface EstadoErp {
  configurado: boolean;
  host: string | null;
  activa: boolean;
  compania: string | null;
  companiaDelServidor: string | null;
  automatico: boolean;
  marcas: boolean;
  asistencia: boolean;
  permisos: boolean;
  vacaciones: boolean;
  adelantos: boolean;
  diario: boolean;
  /** Los ajustes de asistencia se configuran en el ERP (ADR-116). */
  ajustes: boolean;
  ultimaAutomatica: { cuando: string; ok: boolean; fichasCambiadas?: number; bajas?: number; error?: string } | null;
}

interface PruebaErp {
  usuario: string;
  companias: string[];
  compania: string | null;
  companiaExiste: boolean;
  empleados: number | null;
  activos: number | null;
}

interface ErpResumen {
  id: string;
  nombre: string;
  cargo: string | null;
  area: string | null;
  estado: string | null;
}

interface FilaPersona {
  empleadoId: number;
  sucursal: string;
  pin: string;
  nombre: string;
  activo: boolean;
  cargo: string | null;
  marcas: number;
  /** Cuantas de sus marcas ya estan en el ERP: al cambiar el vinculo, se mueven. */
  marcasEnErp: number;
  vinculo: { estado: 'vinculada' | 'ignorada'; erp: ErpResumen | null; confirmado: string; datosTraidos: string | null } | null;
  sugerencia: {
    estado: 'unica' | 'dudosa' | 'sin_pareja';
    sugerido: ErpResumen | null;
    porDescarte: boolean;
    candidatos: Array<ErpResumen & { puntaje: number }>;
  } | null;
}

interface PersonasErp {
  compania: string;
  resumen: {
    fichas: number;
    activas: number;
    vinculadas: number;
    ignoradas: number;
    sugeridas: number;
    dudosas: number;
    sinPareja: number;
    erpActivos: number;
    erpSinFicha: number;
  };
  fichas: FilaPersona[];
  erp: Array<ErpResumen & { fichas: number }>;
}

interface CambioFicha {
  campo: string;
  etiqueta: string;
  regla: 'erp' | 'si_vacio' | 'cargo_fuera' | 'baja' | 'quitar';
  actual: string | null;
  delErp: string | null;
}

interface ContactoAlErp {
  campo: string;
  etiqueta: string;
  enElErp: string | null;
  enLaApp: string;
}

interface PreviaErp {
  fichas: Array<{
    empleadoId: number;
    sucursal: string;
    pin: string;
    nombre: string;
    activo: boolean;
    erp: { id: string; nombre: string | null; existe: boolean };
    datosTraidos: string | null;
    cambios: CambioFicha[];
    alErp: ContactoAlErp[];
  }>;
  resumen: {
    vinculadas: number;
    conCambios: number;
    cargosFuera: number;
    contactosAlErp: number;
    datos: number;
    /** Datos que son solo del ERP y la app todavia tiene: se borran de la app (ADR-055). */
    aQuitar: number;
    cargos: number;
    bajas: number;
    noEstanEnElErp: number;
  };
}

interface MarcasErp {
  total: number;
  enviadas: number;
  errores: number;
  porMandar: number;
  porBorrar: number;
  motivos: Array<{ estado: 'error' | 'no_se_borra'; motivo: string | null; cantidad: number }>;
  trabajador: {
    pausaHasta: string | null;
    ultimoError: string | null;
    ultimaVuelta: string | null;
    mandadas: number;
    borradas: number;
    enCurso: boolean;
  };
}

/** GET /integraciones/erpnext/ajustes: los ajustes de asistencia que se configuran en el ERP (ADR-116). */
interface AjustesErpResumen {
  activo: boolean;
  version: string | null;
  recibido: string | null;
  generado: string | null;
  cuenta: CuentaAjustesErp | null;
  ultimaConsulta: {
    consultado: string;
    ok: boolean;
    version: string | null;
    error: string | null;
    acusado: boolean;
    documentos?: { publicados: number; archivados: number; pendientes: string[] };
  } | null;
}

interface CuentaAjustesErp {
  horarios: number;
  personas: number;
  conHorario: number;
  deConfianza: number;
  bancosDeHoras: number;
  feriados: number;
  /** null = este ERP no manda documentos (ADR-117). */
  documentos?: number | null;
  reglasSolicitudes?: { vacaciones: boolean; finanzas: boolean; horasExtra: boolean };
  /** El ERP define qué puede hacer cada rol en la app (ADR-119). */
  permisosApp?: boolean;
}

/** GET /integraciones/erpnext/diario: el control diario (contrato E8, ADR-107). */
interface DiarioErp {
  enErp: number;
  errores: number;
  motivos: Array<{ motivo: string | null; cantidad: number }>;
  plan: {
    calculado: string;
    desde: string;
    hasta: string;
    ultimaMarca: string | null;
    recortado: boolean;
    dias: number;
    porMandar: number;
    porCambiar: number;
    porQuitar: number;
  } | null;
  trabajador: AsistenciaErp['trabajador'];
}

interface AsistenciaErp {
  enErp: number;
  errores: number;
  motivos: Array<{ estado: 'error' | 'no_se_anula'; motivo: string | null; cantidad: number }>;
  plan: {
    calculado: string;
    desde: string | null;
    hasta: string;
    ultimaMarca: string | null;
    recortado: boolean;
    dias: number;
    presentes: number;
    ausentes: number;
    omitidos: {
      permiso: number;
      feriado: number;
      descanso: number;
      antes_del_ingreso: number;
      inactivo_en_el_erp: number;
      despues_de_la_baja: number;
    };
    porMandar: number;
    porCambiar: number;
    porAnular: number;
  } | null;
  trabajador: {
    enCurso: boolean;
    pausaHasta: string | null;
    ultimoError: string | null;
    ultimaVuelta: string | null;
    total: number;
    hechas: number;
  };
}

interface PermisosErp {
  plan: { aprobados: number; porMandar: number; porCambiar: number; porAnular: number };
  enErp: number;
  omitidos: number;
  fuera: number;
  errores: number;
  motivos: Array<{ estado: 'error' | 'no_se_anula' | 'fuera'; motivo: string | null; cantidad: number }>;
  preparacion: {
    cuando: string;
    tipos: { listos: string[]; creados: string[]; actualizados: string[] };
    listas: { anios: number[]; creadas: string[]; actualizadas: string[] };
    asignaciones: { creadas: string[]; anuladas: string[] };
    lunesViernes: string[];
  } | null;
  trabajador: { enCurso: boolean; pausaHasta: string | null; ultimoError: string | null; ultimaVuelta: string | null };
}

interface VacacionesErp {
  plan: { personas: number; conSaldo: number; porMandar: number; porCambiar: number; porAnular: number; deBaja: number };
  enErp: number;
  revisar: number;
  errores: number;
  motivos: Array<{ estado: 'error' | 'revisar'; motivo: string | null; cantidad: number }>;
  trabajador: { enCurso: boolean; pausaHasta: string | null; ultimoError: string | null; ultimaVuelta: string | null };
}

interface ComparacionVacaciones {
  personas: number;
  iguales: number;
  distintas: number;
  detalle: Array<{ erpEmpleado: string; nombre: string; app: number; erp: number | null; diferencia: number | null; error?: string }>;
}

/** El control de la integracion (fase 6): la app contra lo que hay de verdad en el ERP. */
interface ResultadoControl {
  cuando: string;
  origen: 'noche' | 'manual';
  ok: boolean;
  diferencias: number;
  areas: Array<{ clave: string; titulo: string; estado: 'ok' | 'diferencias' | 'apagada' | 'error'; detalle: string[] }>;
  desde: string;
  hasta: string;
  dias: Array<{ fecha: string; marcasApp: number; marcasErp: number | null; diasApp: number; diasErp: number | null }>;
}

/** Que tipo de licencia del ERP recibe cada tipo de permiso de la app (ADR-051). */
const TIPOS_A_LICENCIA: Array<{ app: string; erp: string; nota: string }> = [
  { app: 'Vacación y a cuenta de vacación', erp: 'Vacación', nota: 'con goce' },
  { app: 'Permiso con goce', erp: 'Permiso con goce', nota: 'con goce' },
  { app: 'Permiso sin goce', erp: 'Permiso sin goce', nota: 'sin goce, sin saldo' },
  { app: 'Licencia médica', erp: 'Licencia médica', nota: 'con goce' },
  { app: 'Otro', erp: 'Otro permiso', nota: 'con goce' },
];

interface EnvioErp {
  id: number;
  tipo: string;
  erpEmpleado: string;
  ficha: string | null;
  campos: string[];
  cambiados: string[] | null;
  /** El documento que se creo en el ERP (los adelantos). */
  documento: string | null;
  intentos: number;
  ultimoError: string | null;
  proximoIntento: string;
  creado: string;
  enviado: string | null;
}

interface EnviosErp {
  resumen: { pendientes: number; errores: number; enviados: number };
  errores: EnvioErp[];
  pendientes: EnvioErp[];
  enviados: EnvioErp[];
}

type Filtro = 'pendientes' | 'activas' | 'vinculadas' | 'ignoradas' | 'inactivas' | 'todas';

const FILTROS: Array<{ label: string; value: Filtro }> = [
  { label: 'Activas sin vincular', value: 'pendientes' },
  { label: 'Todas las activas', value: 'activas' },
  { label: 'Vinculadas', value: 'vinculadas' },
  { label: 'No van al ERP', value: 'ignoradas' },
  { label: 'Inactivas', value: 'inactivas' },
  { label: 'Todas', value: 'todas' },
];

const REGLAS: Record<CambioFicha['regla'], string> = {
  erp: 'Manda el ERP',
  si_vacio: 'Se completa (estaba vacío)',
  cargo_fuera: 'No está en el organigrama: agregarlo en Cargos',
  baja: 'Baja: se desactiva',
  quitar: 'Se borra de la app: queda solo en el ERP',
};

/** Campos del ERP, para mostrar que se escribio. */
const CAMPOS_ERP: Record<string, string> = {
  cell_number: 'teléfono',
  personal_email: 'correo personal',
  current_address: 'dirección',
  marital_status: 'estado civil',
  person_to_be_contacted: 'contacto de emergencia',
  relation: 'parentesco',
  emergency_phone_number: 'teléfono de emergencia',
};

/**
 * Configuracion → Integraciones (ADR-047 a 051): conectar con ERPNext,
 * emparejar las fichas con los empleados del ERP, traer sus datos (a mano o
 * solo), mandar las marcas, el dia calculado y los permisos aprobados, y ver
 * lo que la app escribe en el ERP (el contacto). Apagada, la app no llama al
 * ERP y nada cambia.
 */
@Component({
  selector: 'app-integraciones-config',
  imports: [DatePipe, FormsModule, ConfirmDialog, ButtonModule, SelectModule, CheckboxModule, LlavesIntegracion],
  providers: [ConfirmationService],
  templateUrl: './integraciones-config.html',
})
export class IntegracionesConfig implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);
  /** Para que las pestañas de horarios, feriados y tolerancias se enteren del cambio (ADR-116). */
  private readonly ajustesErp = inject(AjustesErpService);

  readonly estado = signal<EstadoErp | null>(null);
  readonly prueba = signal<PruebaErp | null>(null);
  readonly probando = signal(false);
  readonly guardando = signal(false);
  readonly personas = signal<PersonasErp | null>(null);
  readonly cargandoPersonas = signal(false);
  readonly filtro = signal<Filtro>('pendientes');
  readonly eligiendo = signal<number | null>(null);
  readonly previa = signal<PreviaErp | null>(null);
  readonly cargandoPrevia = signal(false);
  readonly aplicando = signal(false);
  readonly verSinFicha = signal(false);
  readonly envios = signal<EnviosErp | null>(null);
  readonly cargandoEnvios = signal(false);
  readonly enviosAdelantos = signal<EnviosErp | null>(null);
  readonly cargandoEnviosAdelantos = signal(false);
  readonly marcas = signal<MarcasErp | null>(null);
  readonly cargandoMarcas = signal(false);
  private refresco: ReturnType<typeof setTimeout> | null = null;
  readonly permisos = signal<PermisosErp | null>(null);
  readonly cargandoPermisos = signal(false);
  readonly vacaciones = signal<VacacionesErp | null>(null);
  readonly cargandoVacaciones = signal(false);
  readonly comparacion = signal<ComparacionVacaciones | null>(null);
  readonly comparando = signal(false);
  readonly control = signal<ResultadoControl | null>(null);
  readonly estadoControl: Record<string, string> = { ok: 'Coincide', diferencias: 'Diferencias', apagada: 'Apagado', error: 'Error' };
  readonly revisando = signal(false);
  readonly tiposALicencia = TIPOS_A_LICENCIA;
  readonly asistencia = signal<AsistenciaErp | null>(null);
  readonly cargandoAsistencia = signal(false);
  private refrescoAsistencia: ReturnType<typeof setTimeout> | null = null;

  /** Avance de la vuelta en curso de la asistencia (0 a 100). */
  readonly avanceAsistencia = computed(() => {
    const t = this.asistencia()?.trabajador;
    return t && t.total ? Math.min(100, Math.round((t.hechas / t.total) * 100)) : 0;
  });
  readonly ajustes = signal<AjustesErpResumen | null>(null);
  readonly cargandoAjustes = signal(false);
  readonly diario = signal<DiarioErp | null>(null);
  readonly cargandoDiario = signal(false);
  private refrescoDiario: ReturnType<typeof setTimeout> | null = null;
  readonly avanceDiario = computed(() => {
    const t = this.diario()?.trabajador;
    return t && t.total ? Math.min(100, Math.round((t.hechas / t.total) * 100)) : 0;
  });

  /** Avance de las marcas: cuantas estan en el ERP de las que tienen que estar (0 a 100). */
  readonly avanceMarcas = computed(() => {
    const m = this.marcas();
    return m && m.total ? Math.min(100, Math.round((m.enviadas / m.total) * 100)) : 0;
  });

  readonly filtros = FILTROS;
  readonly reglas = REGLAS;

  readonly companias = computed(() => {
    const lista = this.prueba()?.companias ?? [];
    const actual = this.estado()?.compania;
    return actual && !lista.includes(actual) ? [actual, ...lista] : lista;
  });

  /** Si el ERP no respondió a la prueba, no se sabe: las secciones se cargan igual. */
  readonly companiaExiste = computed(() => this.prueba()?.companiaExiste !== false);

  readonly filas = computed(() => {
    const p = this.personas();
    if (!p) return [];
    const f = this.filtro();
    return p.fichas.filter((x) => {
      if (f === 'pendientes') return x.activo && !x.vinculo;
      if (f === 'activas') return x.activo;
      if (f === 'vinculadas') return x.vinculo?.estado === 'vinculada';
      if (f === 'ignoradas') return x.vinculo?.estado === 'ignorada';
      if (f === 'inactivas') return !x.activo;
      return true;
    });
  });

  /** Sugerencias unicas entre las filas visibles, para confirmarlas de una vez. */
  readonly sugeridasVisibles = computed(() =>
    this.filas().filter((x) => !x.vinculo && x.sugerencia?.estado === 'unica' && x.sugerencia.sugerido),
  );

  readonly erpSinFicha = computed(() => (this.personas()?.erp ?? []).filter((e) => e.estado === 'Active' && e.fichas === 0));

  readonly opcionesErp = computed(() =>
    (this.personas()?.erp ?? []).map((e) => ({
      value: e.id,
      label: [e.nombre, e.cargo, e.area, e.estado !== 'Active' ? e.estado : null].filter(Boolean).join(' · '),
    })),
  );

  readonly conCambios = computed(() =>
    (this.previa()?.fichas ?? []).filter((f) => f.cambios.length > 0 || f.alErp.length > 0),
  );

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  ngOnDestroy(): void {
    if (this.refresco) clearTimeout(this.refresco);
    if (this.refrescoAsistencia) clearTimeout(this.refrescoAsistencia);
    if (this.refrescoDiario) clearTimeout(this.refrescoDiario);
  }

  async cargar(): Promise<void> {
    try {
      this.estado.set(await this.api.get<EstadoErp>('/integraciones/erpnext'));
      if (this.estado()?.configurado) await this.probar(true);
      if (this.estado()?.configurado && this.estado()?.compania && this.companiaExiste()) {
        await Promise.all([
          this.cargarPersonas(),
          this.cargarEnvios(),
          this.cargarMarcas(),
          this.cargarAsistencia(),
          this.cargarDiario(),
          this.cargarAjustes(),
          this.cargarPermisos(),
          this.cargarVacaciones(),
          this.cargarControl(),
          this.cargarEnviosAdelantos(),
        ]);
      }
    } catch (e) {
      this.error(e, 'No se pudo leer la integración');
    }
  }

  /** "Probar conexión". Callada al abrir la pantalla: sin avisos, para ver ya si la compañía guardada existe en el ERP. */
  async probar(callada = false): Promise<void> {
    this.probando.set(true);
    try {
      this.prueba.set(await this.api.post<PruebaErp>('/integraciones/erpnext/probar', {}));
      if (!callada) this.toast.add({ severity: 'success', summary: 'El ERP responde', detail: `Conectado como ${this.prueba()!.usuario}` });
    } catch (e) {
      this.prueba.set(null);
      if (!callada) this.error(e, 'No se pudo conectar con el ERP');
    } finally {
      this.probando.set(false);
    }
  }

  async guardar(cambio: {
    activa?: boolean;
    compania?: string | null;
    automatico?: boolean;
    marcas?: boolean;
    asistencia?: boolean;
    permisos?: boolean;
    vacaciones?: boolean;
    adelantos?: boolean;
    diario?: boolean;
    ajustes?: boolean;
  }): Promise<void> {
    this.guardando.set(true);
    try {
      this.estado.set(await this.api.put<EstadoErp>('/integraciones/erpnext', cambio));
      if (cambio.activa !== undefined) {
        this.toast.add({
          severity: 'success',
          summary: cambio.activa ? 'Integración prendida' : 'Integración apagada',
          detail: cambio.activa
            ? 'Lo que vino del ERP queda con candado y el contacto se guarda también en el ERP'
            : 'La app no llama al ERP',
        });
      }
      if (cambio.automatico !== undefined) {
        this.toast.add({
          severity: 'success',
          summary: cambio.automatico ? 'Actualización automática prendida' : 'Actualización automática apagada',
          detail: cambio.automatico ? 'Cada 15 minutos se traen los cambios del ERP' : 'Los datos se traen con el botón',
        });
      }
      if (cambio.marcas !== undefined) {
        this.toast.add({
          severity: 'success',
          summary: cambio.marcas ? 'Marcas al ERP prendido' : 'Marcas al ERP apagado',
          detail: cambio.marcas ? 'Empieza por el historial, de la más vieja a la más nueva' : 'No se manda ni se saca nada del ERP',
        });
      }
      if (cambio.asistencia !== undefined) {
        this.toast.add({
          severity: 'success',
          summary: cambio.asistencia ? 'Días al ERP prendido' : 'Días al ERP apagado',
          detail: cambio.asistencia ? 'Se mandan los días calculados hasta ayer' : 'No se manda ni se anula nada en el ERP',
        });
      }
      if (cambio.diario !== undefined) {
        this.toast.add({
          severity: 'success',
          summary: cambio.diario ? 'Control diario al ERP prendido' : 'Control diario al ERP apagado',
          detail: cambio.diario ? 'Va cada día con sus marcas, desde el mes anterior hasta ayer' : 'No se manda ni se quita nada en el ERP',
        });
      }
      // "Prender todo" de Solicitudes al ERP (ADR-065): un solo aviso, no tres.
      const todo = cambio.permisos === true && cambio.vacaciones === true && cambio.adelantos === true;
      if (todo) {
        this.toast.add({
          severity: 'success',
          summary: 'Solicitudes al ERP prendido',
          detail: 'Permisos y vacaciones, saldos de vacaciones, y anticipos y préstamos van al ERP',
        });
      }
      if (cambio.permisos !== undefined && !todo) {
        this.toast.add({
          severity: 'success',
          summary: cambio.permisos ? 'Permisos al ERP prendido' : 'Permisos al ERP apagado',
          detail: cambio.permisos ? 'Primero se prepara el ERP; después van las licencias' : 'No se manda ni se anula nada en el ERP',
        });
      }
      if (cambio.vacaciones !== undefined && !todo) {
        this.toast.add({
          severity: 'success',
          summary: cambio.vacaciones ? 'Saldos de vacaciones al ERP prendido' : 'Saldos de vacaciones al ERP apagado',
          detail: cambio.vacaciones ? 'Va una asignación por persona; las licencias ya mandadas la consumen' : 'No se manda ni se cambia nada en el ERP',
        });
      }
      if (cambio.adelantos !== undefined && !todo) {
        this.toast.add({
          severity: 'success',
          summary: cambio.adelantos ? 'Anticipos y préstamos al ERP prendido' : 'Anticipos y préstamos al ERP apagado',
          detail: cambio.adelantos
            ? 'Cada anticipo o préstamo que RR.HH. apruebe va al ERP: contabilidad lo acepta y Tesorería lo paga'
            : 'Los que se aprueben quedan solo en la app; los que ya están en el ERP no se tocan',
        });
      }
      if (cambio.adelantos !== undefined) setTimeout(() => void this.cargarEnviosAdelantos(), 1500);
      if (cambio.permisos !== undefined || cambio.activa !== undefined) setTimeout(() => void this.cargarPermisos(), 1500);
      if (cambio.vacaciones !== undefined || cambio.activa !== undefined) setTimeout(() => void this.cargarVacaciones(), 1500);
      if (cambio.marcas !== undefined || cambio.activa !== undefined) await this.cargarMarcas();
      if (cambio.asistencia !== undefined || cambio.activa !== undefined) await this.cargarAsistencia();
      if (cambio.diario !== undefined || cambio.activa !== undefined) await this.cargarDiario();
      if (cambio.ajustes !== undefined) {
        this.toast.add({
          severity: 'success',
          summary: cambio.ajustes ? 'Ajustes de asistencia desde el ERP' : 'Ajustes de asistencia otra vez en la app',
          detail: cambio.ajustes
            ? 'Horarios, tolerancia, feriados y reglas se configuran en el ERP'
            : 'Se vuelve a calcular con los horarios, la tolerancia y los feriados de la app',
        });
      }
      if (cambio.ajustes !== undefined || cambio.activa !== undefined) await this.cargarAjustes();
      if (cambio.compania !== undefined) await this.cargar();
    } catch (e) {
      this.error(e, 'No se pudo guardar');
      this.estado.set(await this.api.get<EstadoErp>('/integraciones/erpnext'));
    } finally {
      this.guardando.set(false);
    }
  }

  // ---------- emparejar ----------

  async cargarPersonas(): Promise<void> {
    this.cargandoPersonas.set(true);
    try {
      this.personas.set(await this.api.get<PersonasErp>('/integraciones/erpnext/personas'));
    } catch (e) {
      this.error(e, 'No se pudieron traer los empleados del ERP');
    } finally {
      this.cargandoPersonas.set(false);
    }
  }

  /** Cambiar o quitar el vinculo de una ficha con marcas en el ERP las saca de esa persona: se avisa antes. */
  vincular(f: FilaPersona, erpEmpleado: string | null): void {
    const actual = f.vinculo?.estado === 'vinculada' ? f.vinculo.erp : null;
    if (!actual || !f.marcasEnErp || actual.id === erpEmpleado) {
      void this.vincularAhora(f, erpEmpleado);
      return;
    }
    this.confirmar.confirm({
      header: 'Cambiar el vínculo',
      message: `Las ${f.marcasEnErp} marcas de ${f.nombre} que están en el ERP se sacan de ${actual.nombre}${
        erpEmpleado ? ' y se mandan a la persona nueva' : ''
      }.`,
      acceptLabel: 'Cambiar',
      rejectLabel: 'Volver',
      accept: () => void this.vincularAhora(f, erpEmpleado),
      reject: () => this.eligiendo.set(null),
    });
  }

  private async vincularAhora(f: FilaPersona, erpEmpleado: string | null): Promise<void> {
    try {
      await this.api.put(`/integraciones/erpnext/personas/${f.empleadoId}`, { erpEmpleado });
      this.eligiendo.set(null);
      this.previa.set(null);
      await this.cargarPersonas();
    } catch (e) {
      this.error(e, 'No se pudo vincular');
    }
  }

  quitar(f: FilaPersona): void {
    if (!f.marcasEnErp) {
      void this.quitarAhora(f);
      return;
    }
    this.confirmar.confirm({
      header: 'Quitar el vínculo',
      message: `Las ${f.marcasEnErp} marcas de ${f.nombre} que están en el ERP se sacan del ERP.`,
      acceptLabel: 'Quitar',
      rejectLabel: 'Volver',
      accept: () => void this.quitarAhora(f),
    });
  }

  private async quitarAhora(f: FilaPersona): Promise<void> {
    try {
      await this.api.del(`/integraciones/erpnext/personas/${f.empleadoId}`);
      this.previa.set(null);
      await this.cargarPersonas();
    } catch (e) {
      this.error(e, 'No se pudo quitar el vínculo');
    }
  }

  confirmarSugeridas(): void {
    const ids = this.sugeridasVisibles().map((x) => x.empleadoId);
    if (!ids.length) return;
    this.confirmar.confirm({
      header: 'Confirmar sugerencias',
      message: `Se vinculan ${ids.length} fichas con la persona que les sugiere el ERP. Después se puede cambiar cualquiera.`,
      acceptLabel: 'Confirmar',
      rejectLabel: 'Volver',
      accept: async () => {
        try {
          const r = await this.api.post<{ confirmadas: number }>('/integraciones/erpnext/personas/confirmar-sugeridas', {
            empleadoIds: ids,
          });
          this.toast.add({ severity: 'success', summary: `${r.confirmadas} fichas vinculadas` });
          this.previa.set(null);
          await this.cargarPersonas();
        } catch (e) {
          this.error(e, 'No se pudieron confirmar');
        }
      },
    });
  }

  // ---------- datos desde el ERP ----------

  async verPrevia(): Promise<void> {
    this.cargandoPrevia.set(true);
    try {
      this.previa.set(await this.api.get<PreviaErp>('/integraciones/erpnext/datos'));
    } catch (e) {
      this.error(e, 'No se pudo armar la vista previa');
    } finally {
      this.cargandoPrevia.set(false);
    }
  }

  aplicarTodo(): void {
    const r = this.previa()?.resumen;
    if (!r) return;
    const bajas = r.bajas ? ` ${r.bajas} ${r.bajas === 1 ? 'ficha se da' : 'fichas se dan'} de baja.` : '';
    const cargos = r.cargos
      ? ` ${r.cargos} ${r.cargos === 1 ? 'cargo cambia' : 'cargos cambian'} al del ERP: mueven el organigrama (área, a quién reporta, quién aprueba sus permisos y quién es jefe).`
      : '';
    const contactos = r.contactosAlErp
      ? this.estado()?.activa
        ? ` El contacto de ${r.contactosAlErp} ${r.contactosAlErp === 1 ? 'ficha se guarda' : 'fichas se guarda'} en el ERP.`
        : ` El contacto de ${r.contactosAlErp} ${r.contactosAlErp === 1 ? 'ficha' : 'fichas'} no va al ERP: la integración está apagada.`
      : '';
    const quitar = r.aQuitar
      ? ` Se borran de la app ${r.aQuitar} ${r.aQuitar === 1 ? 'dato que queda' : 'datos que quedan'} solo en el ERP (carnet, sueldo, banco y otros datos personales).`
      : '';
    this.confirmar.confirm({
      header: 'Sincronizar las fichas',
      message: `Se actualizan las fichas con ${r.datos} datos del ERP.${cargos}${bajas}${quitar}${contactos} Queda en auditoría.`,
      acceptLabel: 'Aplicar',
      rejectLabel: 'Volver',
      accept: () => void this.aplicar(),
    });
  }

  async aplicar(empleadoId?: number): Promise<void> {
    this.aplicando.set(true);
    try {
      const r = await this.api.post<{
        fichasCambiadas: number;
        bajas: number;
        cargos: number;
        rolesCambiados: Array<{ nombre: string; de: string; a: string }>;
        contactosAlErp: number;
      }>(
        '/integraciones/erpnext/datos/aplicar',
        empleadoId ? { empleadoIds: [empleadoId] } : {},
      );
      const detalle = [
        r.cargos ? `${r.cargos} ${r.cargos === 1 ? 'cargo' : 'cargos'} del ERP` : null,
        ...r.rolesCambiados.map((x) => `${x.nombre}: ${x.de === 'jefe_area' ? 'deja de ser jefe' : 'pasa a jefe'}`),
        r.bajas ? `${r.bajas} dadas de baja` : null,
        r.contactosAlErp ? `${r.contactosAlErp} ${r.contactosAlErp === 1 ? 'contacto va' : 'contactos van'} al ERP` : null,
      ].filter(Boolean);
      this.toast.add({
        severity: 'success',
        summary: `${r.fichasCambiadas} ${r.fichasCambiadas === 1 ? 'ficha actualizada' : 'fichas actualizadas'}`,
        detail: detalle.length ? detalle.join(' · ') : undefined,
        life: r.rolesCambiados.length ? 9000 : 3000,
      });
      await Promise.all([this.verPrevia(), this.cargarPersonas()]);
      // El envio sale enseguida: se mira un poco despues como le fue.
      if (r.contactosAlErp) setTimeout(() => void this.cargarEnvios(), 3000);
    } catch (e) {
      this.error(e, 'No se pudieron traer los datos');
    } finally {
      this.aplicando.set(false);
    }
  }

  tieneDatos(f: PreviaErp['fichas'][number]): boolean {
    return f.cambios.some((c) => c.regla !== 'cargo_fuera') || f.alErp.length > 0;
  }

  // ---------- marcas al ERP ----------

  async cargarMarcas(): Promise<void> {
    if (this.refresco) clearTimeout(this.refresco);
    this.cargandoMarcas.set(true);
    try {
      const m = await this.api.get<MarcasErp>('/integraciones/erpnext/marcas');
      this.marcas.set(m);
      // Mientras manda el historial, el avance se actualiza solo.
      if (this.estado()?.activa && this.estado()?.marcas && (m.porMandar || m.porBorrar)) {
        this.refresco = setTimeout(() => void this.cargarMarcas(), 5000);
      }
    } catch (e) {
      this.error(e, 'No se pudo leer el estado de las marcas');
    } finally {
      this.cargandoMarcas.set(false);
    }
  }

  cambiarMarcas(prender: boolean): void {
    if (!prender) {
      void this.guardar({ marcas: false });
      return;
    }
    const m = this.marcas();
    const faltan = m ? m.porMandar : 0;
    this.confirmar.confirm({
      header: 'Mandar las marcas al ERP',
      message: faltan
        ? `Se ${faltan === 1 ? 'manda 1 marca' : `mandan ${this.num(faltan)} marcas`} de las fichas vinculadas al ERP (lo que falta del historial), como registros sin calcular. La app sigue funcionando mientras tanto. Después, cada marca nueva va sola.`
        : 'El ERP ya tiene todas las marcas de las fichas vinculadas. Desde ahora, cada marca nueva va sola.',
      acceptLabel: 'Mandar',
      rejectLabel: 'Volver',
      accept: () => void this.guardar({ marcas: true }),
      reject: () => this.estado.update((e) => (e ? { ...e } : e)),
    });
  }

  async reintentarMarcas(): Promise<void> {
    try {
      const r = await this.api.post<{ reintentadas: number }>('/integraciones/erpnext/marcas/reintentar', {});
      this.toast.add({ severity: 'success', summary: `${r.reintentadas} ${r.reintentadas === 1 ? 'marca' : 'marcas'} otra vez en camino` });
      await this.cargarMarcas();
    } catch (e) {
      this.error(e, 'No se pudo reintentar');
    }
  }

  // ---------- dias al ERP (asistencia) ----------

  /** `calcular`: corre el motor ahora para ver cuantos dias irian (tarda unos segundos). */
  async cargarAsistencia(calcular = false): Promise<void> {
    if (this.refrescoAsistencia) clearTimeout(this.refrescoAsistencia);
    this.cargandoAsistencia.set(true);
    try {
      const a = await this.api.get<AsistenciaErp>('/integraciones/erpnext/asistencia', calcular ? { calcular: 1 } : undefined);
      this.asistencia.set(a);
      if (a.trabajador.enCurso) this.refrescoAsistencia = setTimeout(() => void this.cargarAsistencia(), 5000);
    } catch (e) {
      this.error(e, 'No se pudo leer el estado de la asistencia');
    } finally {
      this.cargandoAsistencia.set(false);
    }
  }

  async cambiarAsistencia(prender: boolean): Promise<void> {
    if (!prender) {
      void this.guardar({ asistencia: false });
      return;
    }
    // Se calcula antes, para decir cuantos dias van.
    await this.cargarAsistencia(true);
    const p = this.asistencia()?.plan;
    const van = p ? p.porMandar + p.porCambiar : 0;
    this.confirmar.confirm({
      header: 'Mandar los días al ERP',
      message: p
        ? `Van ${this.num(van)} días calculados (${this.num(p.presentes)} presentes y ${this.num(p.ausentes)} ausentes en total), del ${p.desde ?? '—'} al ${p.hasta}, como asistencias confirmadas. Los días con permiso, descanso o feriado sin marcas no van. La app sigue funcionando mientras tanto; después, cada día se manda al terminar.`
        : 'Se mandan los días calculados hasta ayer como asistencias confirmadas.',
      acceptLabel: 'Mandar',
      rejectLabel: 'Volver',
      accept: async () => {
        await this.guardar({ asistencia: true });
        setTimeout(() => void this.cargarAsistencia(), 2000);
      },
      reject: () => this.estado.update((e) => (e ? { ...e } : e)),
    });
  }

  async reintentarAsistencia(): Promise<void> {
    try {
      const r = await this.api.post<{ reintentados: number }>('/integraciones/erpnext/asistencia/reintentar', {});
      this.toast.add({ severity: 'success', summary: `${r.reintentados} ${r.reintentados === 1 ? 'día' : 'días'} otra vez en camino` });
      setTimeout(() => void this.cargarAsistencia(), 2000);
    } catch (e) {
      this.error(e, 'No se pudo reintentar');
    }
  }

  // ---------- control diario al ERP (E8, ADR-107) ----------

  /** `calcular`: corre el motor ahora para ver cuantos dias irian (tarda unos segundos). */
  async cargarDiario(calcular = false): Promise<void> {
    if (this.refrescoDiario) clearTimeout(this.refrescoDiario);
    this.cargandoDiario.set(true);
    try {
      const d = await this.api.get<DiarioErp>('/integraciones/erpnext/diario', calcular ? { calcular: 1 } : undefined);
      this.diario.set(d);
      if (d.trabajador.enCurso) this.refrescoDiario = setTimeout(() => void this.cargarDiario(), 5000);
    } catch (e) {
      this.error(e, 'No se pudo leer el estado del control diario');
    } finally {
      this.cargandoDiario.set(false);
    }
  }

  async cambiarDiario(prender: boolean): Promise<void> {
    if (!prender) {
      void this.guardar({ diario: false });
      return;
    }
    // Se calcula antes, para decir cuantos dias van.
    await this.cargarDiario(true);
    const p = this.diario()?.plan;
    this.confirmar.confirm({
      header: 'Mandar el control diario al ERP',
      message: p
        ? `Van ${this.num(p.porMandar + p.porCambiar)} días, del ${p.desde} al ${p.hasta}, cada uno con sus marcas. En el ERP se ven en RR.HH. → Asistencia → Control diario; la asistencia, los descuentos y la planilla no cambian. Después, cada día se manda al terminar, y de nuevo si cambia.`
        : 'Se manda cada día con sus marcas, desde el primer día del mes anterior hasta ayer.',
      acceptLabel: 'Mandar',
      rejectLabel: 'Volver',
      accept: async () => {
        await this.guardar({ diario: true });
        setTimeout(() => void this.cargarDiario(), 2000);
      },
      reject: () => this.estado.update((e) => (e ? { ...e } : e)),
    });
  }

  // ---------- ajustes de asistencia desde el ERP (ADR-116) ----------

  async cargarAjustes(): Promise<void> {
    try {
      this.ajustes.set(await this.api.get<AjustesErpResumen>('/integraciones/erpnext/ajustes'));
      void this.ajustesErp.cargar(true);
    } catch (e) {
      this.error(e, 'No se pudo leer el estado de los ajustes de asistencia');
    }
  }

  cambiarAjustes(prender: boolean): void {
    this.confirmar.confirm({
      header: prender ? 'Configurar la asistencia en el ERP' : 'Volver a configurar la asistencia en la app',
      message: prender
        ? 'Los horarios, a quién le toca cada uno, la tolerancia, los feriados, las reglas de descuento y el personal de confianza se toman del ERP desde la fecha que el ERP indique para cada persona. Lo anterior se sigue calculando como hasta ahora. En la app esas pantallas quedan de solo lectura.'
        : 'La app vuelve a calcular con sus propios horarios, tolerancia y feriados, también los días que ya se calcularon con los del ERP. La copia de los ajustes del ERP se conserva.',
      acceptLabel: prender ? 'Tomar del ERP' : 'Volver a la app',
      rejectLabel: 'Cancelar',
      accept: () => void this.guardar({ ajustes: prender }),
      reject: () => this.estado.update((e) => (e ? { ...e } : e)),
    });
  }

  async traerAjustes(): Promise<void> {
    this.cargandoAjustes.set(true);
    try {
      const antes = this.ajustes()?.version ?? null;
      const r = await this.api.post<AjustesErpResumen>('/integraciones/erpnext/ajustes/traer', {});
      this.ajustes.set(r);
      void this.ajustesErp.cargar(true);
      const u = r.ultimaConsulta;
      if (u && !u.ok) this.toast.add({ severity: 'error', summary: 'No se pudieron traer los ajustes', detail: u.error ?? undefined, life: 8000 });
      else this.toast.add({ severity: 'success', summary: r.version !== antes ? 'Ajustes nuevos aplicados' : 'Sin cambios en el ERP' });
    } catch (e) {
      this.error(e, 'No se pudieron traer los ajustes');
    } finally {
      this.cargandoAjustes.set(false);
    }
  }

  async reintentarDiario(): Promise<void> {
    try {
      const r = await this.api.post<{ reintentados: number }>('/integraciones/erpnext/diario/reintentar', {});
      this.toast.add({ severity: 'success', summary: `${r.reintentados} ${r.reintentados === 1 ? 'día' : 'días'} otra vez en camino` });
      setTimeout(() => void this.cargarDiario(), 2000);
    } catch (e) {
      this.error(e, 'No se pudo reintentar');
    }
  }

  // ---------- permisos al ERP ----------

  async cargarPermisos(): Promise<void> {
    this.cargandoPermisos.set(true);
    try {
      const p = await this.api.get<PermisosErp>('/integraciones/erpnext/permisos');
      this.permisos.set(p);
      if (p.trabajador.enCurso) setTimeout(() => void this.cargarPermisos(), 3000);
    } catch (e) {
      this.error(e, 'No se pudo leer el estado de los permisos');
    } finally {
      this.cargandoPermisos.set(false);
    }
  }

  /**
   * "Prender todo" de Solicitudes al ERP (ADR-065): las tres partes juntas, con
   * una sola confirmacion que dice lo que va a pasar en cada una.
   */
  prenderTodo(): void {
    const p = this.permisos()?.plan;
    const v = this.vacaciones()?.plan;
    const permisos = p ? p.porMandar + p.porCambiar : 0;
    const personas = v ? v.porMandar + v.porCambiar : 0;
    this.confirmar.confirm({
      header: 'Prender Solicitudes al ERP',
      message: [
        `Permisos y vacaciones: van ${this.num(permisos)} ${permisos === 1 ? 'permiso aprobado' : 'permisos aprobados'} como licencias (antes se preparan en el ERP los tipos de licencia y los feriados).`,
        `Saldos de vacaciones: una asignación para ${this.num(personas)} ${personas === 1 ? 'persona' : 'personas'}.`,
        'Anticipos y préstamos: desde ahora, cada uno que RR.HH. apruebe va al ERP: contabilidad lo acepta y Tesorería lo paga (lo aprobado antes queda en la app).',
        'Sin correos al trabajador.',
      ].join(' '),
      acceptLabel: 'Prender todo',
      rejectLabel: 'Volver',
      accept: () => void this.guardar({ permisos: true, vacaciones: true, adelantos: true }),
    });
  }

  cambiarPermisos(prender: boolean): void {
    if (!prender) {
      void this.guardar({ permisos: false });
      return;
    }
    const p = this.permisos()?.plan;
    const van = p ? p.porMandar + p.porCambiar : 0;
    this.confirmar.confirm({
      header: 'Mandar los permisos al ERP',
      message: `Van ${this.num(van)} ${van === 1 ? 'permiso aprobado' : 'permisos aprobados'} como licencias aprobadas. Antes se dejan listos en el ERP los tipos de licencia en español y las listas de feriados, y se anulan las asistencias que la app mandó en esos días. Sin correos al trabajador.`,
      acceptLabel: 'Mandar',
      rejectLabel: 'Volver',
      accept: () => void this.guardar({ permisos: true }),
      reject: () => this.estado.update((e) => (e ? { ...e } : e)),
    });
  }

  async reintentarPermisos(): Promise<void> {
    try {
      const r = await this.api.post<{ reintentados: number }>('/integraciones/erpnext/permisos/reintentar', {});
      this.toast.add({ severity: 'success', summary: `${r.reintentados} ${r.reintentados === 1 ? 'permiso' : 'permisos'} otra vez en camino` });
      setTimeout(() => void this.cargarPermisos(), 2000);
    } catch (e) {
      this.error(e, 'No se pudo reintentar');
    }
  }

  // ---------- saldos de vacaciones al ERP (fase 4b) ----------

  async cargarVacaciones(): Promise<void> {
    this.cargandoVacaciones.set(true);
    try {
      const v = await this.api.get<VacacionesErp>('/integraciones/erpnext/vacaciones');
      this.vacaciones.set(v);
      if (v.trabajador.enCurso) setTimeout(() => void this.cargarVacaciones(), 3000);
    } catch (e) {
      this.error(e, 'No se pudo leer el estado de los saldos de vacaciones');
    } finally {
      this.cargandoVacaciones.set(false);
    }
  }

  cambiarVacaciones(prender: boolean): void {
    if (!prender) {
      void this.guardar({ vacaciones: false });
      return;
    }
    const v = this.vacaciones()?.plan;
    const van = v ? v.porMandar + v.porCambiar : 0;
    this.confirmar.confirm({
      header: 'Mandar los saldos de vacaciones al ERP',
      message: `Va una asignación de "Vacación" para ${this.num(van)} ${van === 1 ? 'persona' : 'personas'}, desde su fecha de ingreso, con los días ganados más los ajustes de la app. Las licencias que ya se mandan la consumen: el saldo del ERP queda igual al de la app. El ERP no calcula nada.`,
      acceptLabel: 'Mandar',
      rejectLabel: 'Volver',
      accept: () => void this.guardar({ vacaciones: true }),
      reject: () => this.estado.update((e) => (e ? { ...e } : e)),
    });
  }

  async reintentarVacaciones(): Promise<void> {
    try {
      const r = await this.api.post<{ reintentados: number }>('/integraciones/erpnext/vacaciones/reintentar', {});
      this.toast.add({ severity: 'success', summary: `${r.reintentados} ${r.reintentados === 1 ? 'persona' : 'personas'} otra vez en camino` });
      setTimeout(() => void this.cargarVacaciones(), 2000);
    } catch (e) {
      this.error(e, 'No se pudo reintentar');
    }
  }

  async compararVacaciones(): Promise<void> {
    this.comparando.set(true);
    try {
      this.comparacion.set(await this.api.get<ComparacionVacaciones>('/integraciones/erpnext/vacaciones/comparar'));
    } catch (e) {
      this.error(e, 'No se pudieron comparar los saldos');
    } finally {
      this.comparando.set(false);
    }
  }

  // ---------- control (fase 6) ----------

  async cargarControl(): Promise<void> {
    try {
      this.control.set(await this.api.get<ResultadoControl | null>('/integraciones/erpnext/control'));
    } catch (e) {
      this.error(e, 'No se pudo leer el último control');
    }
  }

  async revisarControl(): Promise<void> {
    this.revisando.set(true);
    try {
      const r = await this.api.post<ResultadoControl>('/integraciones/erpnext/control', {});
      this.control.set(r);
      this.toast.add(
        r.ok
          ? { severity: 'success', summary: 'La app y el ERP coinciden' }
          : { severity: 'warn', summary: 'Hay diferencias entre la app y el ERP', detail: 'Están en la sección 7' },
      );
    } catch (e) {
      this.error(e, 'No se pudo revisar');
    } finally {
      this.revisando.set(false);
    }
  }

  // ---------- envios al ERP ----------

  async cargarEnvios(): Promise<void> {
    this.cargandoEnvios.set(true);
    try {
      this.envios.set(await this.api.get<EnviosErp>('/integraciones/erpnext/envios'));
    } catch (e) {
      this.error(e, 'No se pudieron leer los envíos');
    } finally {
      this.cargandoEnvios.set(false);
    }
  }

  // ---------- adelantos al ERP (fase 7b, ADR-059) ----------

  async cargarEnviosAdelantos(): Promise<void> {
    this.cargandoEnviosAdelantos.set(true);
    try {
      this.enviosAdelantos.set(await this.api.get<EnviosErp>('/integraciones/erpnext/envios', { tipo: 'adelanto' }));
    } catch (e) {
      this.error(e, 'No se pudieron leer los adelantos');
    } finally {
      this.cargandoEnviosAdelantos.set(false);
    }
  }

  async reintentarAdelanto(id?: number): Promise<void> {
    try {
      const r = await this.api.post<{ reintentados: number }>(
        '/integraciones/erpnext/envios/reintentar',
        id ? { ids: [id] } : { tipo: 'adelanto' },
      );
      this.toast.add({ severity: 'success', summary: `${r.reintentados} ${r.reintentados === 1 ? 'adelanto' : 'adelantos'} en cola otra vez` });
      await this.cargarEnviosAdelantos();
      setTimeout(() => void this.cargarEnviosAdelantos(), 3000);
    } catch (e) {
      this.error(e, 'No se pudo reintentar');
    }
  }

  async reintentar(id?: number): Promise<void> {
    try {
      const r = await this.api.post<{ reintentados: number }>('/integraciones/erpnext/envios/reintentar', id ? { ids: [id] } : {});
      this.toast.add({ severity: 'success', summary: `${r.reintentados} ${r.reintentados === 1 ? 'envío' : 'envíos'} en cola otra vez` });
      await this.cargarEnvios();
      setTimeout(() => void this.cargarEnvios(), 3000);
    } catch (e) {
      this.error(e, 'No se pudo reintentar');
    }
  }

  /** 26062 → "26.062", como el resto de la app. */
  /** '2026-10-02' -> 'vie 02/10'. */
  diaCorto(fecha: string): string {
    const dia = new Date(`${fecha}T12:00:00`).toLocaleDateString('es-BO', { weekday: 'short' }).replace('.', '');
    return `${dia} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
  }

  /** Qué reglas de solicitudes y si los documentos ya vienen del ERP (ADR-117), en una línea. */
  reglasDelErpTexto(c: CuentaAjustesErp): string {
    const r = c.reglasSolicitudes;
    const reglas = [r?.vacaciones ? 'vacaciones' : '', r?.finanzas ? 'anticipos y préstamos' : '', r?.horasExtra ? 'horas extra' : ''].filter(Boolean);
    const partes = [
      reglas.length ? `Reglas de solicitudes que vienen del ERP: ${reglas.join(', ')}.` : 'Este ERP todavía no manda reglas de solicitudes: siguen las de la app.',
      c.documentos === null || c.documentos === undefined ? 'Los documentos siguen subiéndose en la app.' : 'Los documentos se publican desde el ERP.',
      c.permisosApp ? 'Los permisos de cada rol los define el ERP.' : 'Los permisos de cada rol siguen configurándose en la app.',
    ];
    return partes.join(' ');
  }

  num(n: number, decimales?: number): string {
    return decimales === undefined ? n.toLocaleString('es-BO') : n.toLocaleString('es-BO', { maximumFractionDigits: decimales });
  }

  /** Los campos del ERP en palabras: "teléfono, dirección". */
  campos(lista: string[] | null): string {
    return (lista ?? []).map((c) => CAMPOS_ERP[c] ?? c).join(', ');
  }

  private error(e: unknown, titulo: string): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}
