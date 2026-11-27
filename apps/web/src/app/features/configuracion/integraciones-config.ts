import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, NgTemplateOutlet, formatDate } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';
import { AjustesErpService } from '../../core/ajustes-erp.service';
import { LlavesIntegracion } from './llaves-integracion';
import { DiferenciasErp } from './diferencias-erp';
import { AsuetosErp, type AsuetosResumen } from './asuetos-erp';
import { ColectivasErp, type ColectivasResumen } from './colectivas-erp';
import { ApartadoIntegracion } from './apartado-integracion';
import { Interruptor } from './interruptor';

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
  /** Leer el canal de personas del ERP: foto, carnet, organigrama y otros cargos (ADR-131). */
  canal: boolean;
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
  regla: 'erp' | 'si_vacio' | 'cargo_fuera' | 'cargo_conflicto' | 'baja' | 'quitar';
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

/** Los apartados de la pantalla: uno solo a la vista, elegido en la columna de la izquierda. */
type Apartado =
  | 'conexion'
  | 'marcas'
  | 'dias'
  | 'permisos'
  | 'saldos'
  | 'adelantos'
  | 'contacto'
  | 'personas'
  | 'datos'
  | 'ajustes'
  | 'asuetos'
  | 'colectivas'
  | 'llaves'
  | 'control'
  | 'diferencias';

const APARTADOS: Apartado[] = ['conexion', 'marcas', 'dias', 'permisos', 'saldos', 'adelantos', 'contacto', 'personas', 'datos', 'ajustes', 'asuetos', 'colectivas', 'llaves', 'control', 'diferencias'];

/** El punto de la columna: verde al día, naranja para mirar, rojo con error, gris apagado. */
type Punto = 'ok' | 'aviso' | 'mal' | 'off';
interface Linea {
  linea: string;
  estado: Punto;
}
interface ItemNav extends Linea {
  id: Apartado;
  nombre: string;
}
interface GrupoNav {
  titulo: string;
  items: ItemNav[];
}

/** "Cómo funciona" de cada apartado, en frases cortas al costado. */
const COMO: Record<Exclude<Apartado, 'llaves' | 'diferencias' | 'asuetos' | 'colectivas'>, string[]> = {
  conexion: [
    'Apagada, la app no llama al ERP y funciona sola.',
    'Prendida, lo que vino del ERP queda con candado en las fichas y se cambia allá.',
    'El contacto que se edita en la app se guarda también en el ERP.',
  ],
  marcas: [
    'Va como registro de marcación (Employee Checkin), sin calcular: el día lo calcula la app.',
    'Primero todo el historial, de la más vieja a la más nueva; después cada marca nueva.',
    'Si una marca se borra en la app o la ficha cambia de persona, se saca del ERP.',
  ],
  dias: [
    'Presente (con entrada, salida, horas, retraso y salida temprana) o ausente.',
    'No van los descansos ni feriados sin marcas, los días con permiso aprobado (esos los marca la licencia) ni los anteriores al ingreso en el ERP.',
    'Hoy no va: el día no terminó.',
    'Si un día cambia después (una marca tardía, un permiso aprobado), se anula en el ERP y se manda de nuevo.',
    '«Calcular» corre el motor y muestra cuántos días irían, sin mandar nada.',
  ],
  permisos: [
    'El flujo y el saldo de vacaciones siguen en la app; el ERP marca esos días.',
    'Antes, la app deja listos en el ERP los tipos de licencia y los feriados de cada año.',
    'En el ERP, los tipos con goce permiten saldo negativo: el saldo va en Saldos de vacaciones.',
    'Si un permiso se corrige o se anula, la licencia se anula en el ERP.',
  ],
  saldos: [
    'Cada persona tiene en el ERP una asignación de «Vacación» desde su fecha de ingreso, con los días ganados más los ajustes de RR.HH.',
    'Las licencias de Permisos y vacaciones la consumen: el saldo del ERP es el de la app.',
    'Cuando alguien cumple otro año o RR.HH. carga un ajuste, la asignación se actualiza sola.',
    'El ERP no calcula nada.',
  ],
  adelantos: [
    'Se crea confirmado como «Adelanto de empleado», marcado para descontarlo del sueldo.',
    'Tesorería lo paga en Tesorería y Cajas → Pagos → RRHH con el recibo firmado; si lo observa, RR.HH. responde desde la solicitud.',
    'La app lee si ya se pagó, con su comprobante, y cuánto se descontó. Las cuotas van a la planilla desde Descuentos del mes.',
    'Las cuentas (anticipo o préstamo) las configura contabilidad en el ERP.',
    'Lo aprobado con esto apagado queda solo en la app.',
    'La cuenta de integración necesita el rol «Expense Approver» en el ERP.',
  ],
  contacto: [
    'Guardar en la app no espera al ERP: el contacto sale por esta cola.',
    'Si el ERP no responde, se reintenta solo.',
    'Si el ERP rechaza el dato, queda acá con el motivo.',
  ],
  personas: [
    'No hay un dato común entre la app y el ERP: se sugiere por nombre y lo confirma RR.HH.',
    'Varias fichas de una misma persona van al mismo empleado del ERP.',
    'Solo las fichas vinculadas mandan y reciben datos.',
  ],
  datos: [
    'El cargo mueve el organigrama como si se cambiara ahí: la persona pasa al área del cargo y se recalculan los roles.',
    'El teléfono y el contacto de emergencia se editan en la app: del ERP solo se completan si están vacíos, y lo distinto va al ERP.',
    'Carnet, estado civil, género, correo personal, dirección, contrato, sueldo y banco quedan solo en el ERP: si la app los tiene, se borran de ella.',
    'Una baja en el ERP desactiva la ficha; nunca la reactiva.',
  ],
  ajustes: [
    'Se configuran en el ERP, en Recursos Humanos → Horarios de asistencia: los horarios y a quién le toca cada uno, el banco de horas, el personal de confianza, la tolerancia, los feriados y las reglas de descuento.',
    'También las reglas de vacaciones, de anticipos y préstamos y de horas extra, los documentos y los permisos de cada rol, cuando el ERP los manda.',
    'La app lee, guarda una copia y calcula con ella aunque el ERP no responda. El ERP no escribe nada en la app.',
    'Cada cambio rige desde su fecha: lo ya calculado no cambia.',
  ],
  control: [
    'Compara marcas y días (en total y día por día, los últimos 14), licencias, saldos de vacaciones y lo que quedó en espera o con error.',
    'Corre solo cada noche desde las 3 y avisa a los administradores si algo no coincide.',
    'Solo mira: no corrige nada.',
  ],
};

type Filtro = 'pendientes' | 'conMarcas' | 'activas' | 'vinculadas' | 'ignoradas' | 'inactivas' | 'todas';

const FILTROS: Array<{ label: string; value: Filtro }> = [
  { label: 'Activas sin vincular', value: 'pendientes' },
  { label: 'Todas las activas', value: 'activas' },
  { label: 'Vinculadas', value: 'vinculadas' },
  { label: 'No van al ERP', value: 'ignoradas' },
  { label: 'Inactivas', value: 'inactivas' },
  { label: 'Con marcas, sin persona del ERP', value: 'conMarcas' },
  { label: 'Todas', value: 'todas' },
];

const REGLAS: Record<CambioFicha['regla'], string> = {
  erp: 'Manda el ERP',
  si_vacio: 'Se completa (estaba vacío)',
  cargo_fuera: 'No está en el organigrama: agregarlo en Cargos',
  cargo_conflicto: 'El organigrama y la ficha del ERP no coinciden: RR.HH. los alinea en el ERP',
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
  imports: [DatePipe, NgTemplateOutlet, FormsModule, ConfirmDialog, ButtonModule, SelectModule, LlavesIntegracion, ApartadoIntegracion, Interruptor, DiferenciasErp, AsuetosErp, ColectivasErp],
  providers: [ConfirmationService],
  templateUrl: './integraciones-config.html',
})
export class IntegracionesConfig implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);
  /** Para que las pestañas de horarios, feriados y tolerancias se enteren del cambio (ADR-116). */
  private readonly ajustesErp = inject(AjustesErpService);

  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /** El apartado a la vista. Vive en la URL (?ver=marcas): al actualizar sigue en el mismo y un aviso puede abrir uno. */
  readonly ver = signal<Apartado>('conexion');
  readonly como = COMO;
  /** Por qué no respondió el ERP a la prueba de conexión: va en el aviso de arriba, una sola vez. */
  readonly errorConexion = signal<string | null>(null);
  /** Las llaves con las que el ERP lee la app (ADR-118), para la línea de la columna. */
  readonly llaves = signal<{ activas: number; ultimoUso: string | null } | null>(null);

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
  /** Los asuetos del Calendario del ERP (ADR-123). */
  readonly asuetos = signal<AsuetosResumen | null>(null);
  /** Las vacaciones colectivas del ERP (2026-11-18). */
  readonly colectivas = signal<ColectivasResumen | null>(null);
  readonly cargandoAjustes = signal(false);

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
      if (f === 'conMarcas') return !x.vinculo && x.marcas > 0;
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

  /** Con servidor, compañía y la compañía en el ERP: recién ahí existen los demás apartados. */
  readonly listo = computed(() => {
    const e = this.estado();
    return !!e?.configurado && !!e.compania && this.companiaExiste();
  });

  /** La columna de la izquierda: cada apartado con su estado en una línea, agrupados por el sentido en que viaja el dato. */
  readonly grupos = computed<GrupoNav[]>(() => {
    const e = this.estado();
    const conexion: ItemNav = { id: 'conexion', nombre: 'ERPNext', ...this.lineaConexion() };
    const ll = this.llaves();
    const llaves: ItemNav = {
      id: 'llaves',
      nombre: 'Llaves',
      linea: !ll
        ? 'Leyendo…'
        : !ll.activas
          ? 'Ninguna: nadie de afuera lee'
          : `${ll.activas} ${ll.activas === 1 ? 'activa' : 'activas'}${ll.ultimoUso ? ' · usada el ' + this.fechaHora(ll.ultimoUso) : ' · sin usar todavía'}`,
      estado: ll?.activas ? 'ok' : 'off',
    };
    if (!e || !this.listo()) {
      return [
        { titulo: 'Conexión', items: [conexion] },
        { titulo: 'El ERP lee la app', items: [llaves] },
      ];
    }
    const m = this.marcas();
    const a = this.asistencia();
    const pe = this.permisos();
    const va = this.vacaciones();
    const ad = this.enviosAdelantos();
    const en = this.envios();
    const p = this.personas();
    const aj = this.ajustes();
    const c = this.control();
    const cola = (x: EnviosErp | null, prendido: boolean, alDia: (n: number) => string): Linea => {
      if (!e.activa) return { linea: 'Integración apagada', estado: 'off' };
      if (!prendido) return { linea: 'Apagado', estado: 'off' };
      if (!x) return { linea: 'Leyendo…', estado: 'off' };
      if (x.resumen.errores) return { linea: `${this.num(x.resumen.errores)} con error`, estado: 'mal' };
      if (x.resumen.pendientes) return { linea: `${this.num(x.resumen.pendientes)} en cola`, estado: 'aviso' };
      return { linea: alDia(x.resumen.enviados), estado: 'ok' };
    };
    const porVincular = this.activasSinVincular();
    const u = e.ultimaAutomatica;
    const consulta = aj?.ultimaConsulta;
    return [
      { titulo: 'Conexión', items: [conexion] },
      {
        titulo: 'La app manda al ERP',
        items: [
          { id: 'marcas', nombre: 'Marcas', ...this.lineaEnvio(e.marcas, m, m ? m.porMandar + m.porBorrar : 0, m ? `${this.num(m.enviadas)} en el ERP · al día` : '') },
          { id: 'dias', nombre: 'Días calculados', ...this.lineaEnvio(e.asistencia, a, a?.plan ? a.plan.porMandar + a.plan.porCambiar + a.plan.porAnular : 0, a ? `${this.num(a.enErp)} días en el ERP` : '') },
          {
            id: 'permisos',
            nombre: 'Permisos y vacaciones',
            ...this.lineaEnvio(e.permisos, pe, pe ? pe.plan.porMandar + pe.plan.porCambiar + pe.plan.porAnular : 0, pe ? `${this.num(pe.enErp)} de ${this.num(pe.plan.aprobados)} en el ERP` : ''),
          },
          {
            id: 'saldos',
            nombre: 'Saldos de vacaciones',
            ...(e.activa && e.vacaciones && va?.revisar && !va.errores
              ? { linea: `${this.num(va.revisar)} para revisar`, estado: 'aviso' as Punto }
              : this.lineaEnvio(e.vacaciones, va, va ? va.plan.porMandar + va.plan.porCambiar + va.plan.porAnular : 0, va ? `${this.num(va.enErp)} de ${this.num(va.plan.conSaldo)} personas` : '')),
          },
          { id: 'adelantos', nombre: 'Anticipos y préstamos', ...cola(ad, e.adelantos, (n) => `${this.num(n)} en el ERP · cola vacía`) },
          { id: 'contacto', nombre: 'Contacto', ...cola(en, true, (n) => `${this.num(n)} ${n === 1 ? 'enviado' : 'enviados'} · cola vacía`) },
        ],
      },
      {
        titulo: 'La app toma del ERP',
        items: [
          {
            id: 'personas',
            nombre: 'Personas',
            linea: !p ? (this.errorConexion() ? 'Hace falta que el ERP responda' : 'Leyendo…') : porVincular ? `${this.num(porVincular)} ${porVincular === 1 ? 'activa' : 'activas'} sin vincular` : `${this.num(p.resumen.vinculadas)} de ${this.num(p.resumen.fichas)} fichas vinculadas`,
            estado: !p ? (this.errorConexion() ? 'aviso' : 'off') : porVincular ? 'aviso' : 'ok',
          },
          {
            id: 'datos',
            nombre: 'Datos de la persona',
            linea: !e.activa ? 'Integración apagada' : !e.automatico ? 'A mano, con el botón' : !u ? 'Todavía no corrió' : u.ok ? `Al día · ${this.fechaHora(u.cuando)}` : `Sin respuesta desde el ${this.fechaHora(u.cuando)}`,
            estado: !e.activa || !e.automatico || !u ? 'off' : u.ok ? 'ok' : 'aviso',
          },
          {
            id: 'ajustes',
            nombre: 'Ajustes de asistencia',
            linea: !e.activa
              ? 'Integración apagada'
              : !e.ajustes
                ? 'Apagado: rigen los de la app'
                : !aj?.version
                  ? 'Todavía sin traer'
                  : consulta && !consulta.ok
                    ? `Con la copia del ${this.fechaHora(aj.recibido)}`
                    : `${this.num(aj.cuenta?.horarios ?? 0)} horarios · al día`,
            estado: !e.activa || !e.ajustes ? 'off' : !aj?.version || (consulta && !consulta.ok) ? 'aviso' : 'ok',
          },
          this.lineaAsuetos(e.activa),
          this.lineaColectivas(e.activa),
        ],
      },
      { titulo: 'El ERP lee la app', items: [llaves] },
      {
        titulo: 'Revisión',
        items: [
          {
            id: 'control',
            nombre: 'Control de cada noche',
            linea: !c ? 'Todavía no corrió' : `${c.ok ? 'Todo coincide' : 'Hay diferencias'} · ${this.fechaHora(c.cuando)}`,
            estado: !c ? 'off' : c.ok ? 'ok' : 'aviso',
          },
          {
            id: 'diferencias',
            nombre: 'Diferencias con el ERP',
            linea: this.fichasSinErp().fichas ? `${this.num(this.fichasSinErp().fichas)} fichas con marcas sin persona del ERP` : 'Qué tomar y qué borrar',
            estado: this.fichasSinErp().fichas ? 'aviso' : 'off',
          },
        ],
      },
    ];
  });

  private lineaColectivas(activa: boolean): ItemNav {
    const s = this.colectivas();
    const base = { id: 'colectivas' as const, nombre: 'Vacaciones colectivas' };
    if (!activa) return { ...base, linea: 'Integración apagada', estado: 'off' };
    if (!s?.version) return { ...base, linea: s?.estado && !s.estado.ok ? 'Sin respuesta del ERP' : 'Todavía sin traer', estado: 'aviso' };
    if (s.estado && !s.estado.ok) return { ...base, linea: `Con la copia del ${this.fechaHora(s.recibido ?? '')}`, estado: 'aviso' };
    const n = s.colectivas.length;
    return { ...base, linea: `${n} ${n === 1 ? 'aprobada' : 'aprobadas'} · al día`, estado: 'ok' };
  }

  private lineaAsuetos(activa: boolean): ItemNav {
    const s = this.asuetos();
    const hoy = new Date().toLocaleDateString('en-CA');
    const proximos = (s?.asuetos ?? []).filter((a) => a.hasta >= hoy).length;
    const base = { id: 'asuetos' as const, nombre: 'Asuetos' };
    if (!activa) return { ...base, linea: 'Integración apagada', estado: 'off' };
    if (!s?.version) return { ...base, linea: s?.estado && !s.estado.ok ? 'Sin respuesta del ERP' : 'Todavía sin traer', estado: 'aviso' };
    if (s.estado && !s.estado.ok) return { ...base, linea: `Con la copia del ${this.fechaHora(s.recibido ?? '')}`, estado: 'aviso' };
    return { ...base, linea: proximos ? `${proximos} por venir · al día` : `${s.asuetos.length} en la lista · al día`, estado: 'ok' };
  }

  /** Fichas con marcas y sin persona del ERP (de gente que no esta en el ERP, viejas o de prueba): sus marcas no van. */
  readonly fichasSinErp = computed(() => {
    const f = (this.personas()?.fichas ?? []).filter((x) => !x.vinculo && x.marcas > 0);
    return { fichas: f.length, marcas: f.reduce((n, x) => n + x.marcas, 0) };
  });

  verFichasSinErp(): void {
    this.filtro.set('conMarcas');
    this.irA('personas');
  }

  /** Las fichas que piden atención: activas y todavía sin emparejar (las inactivas sin vincular no molestan). */
  readonly activasSinVincular = computed(() => (this.personas()?.fichas ?? []).filter((f) => f.activo && !f.vinculo).length);

  /** Sin conexión lista solo existen la conexión y las llaves: un enlace a otro apartado cae en la conexión. */
  readonly actual = computed<Apartado>(() => (this.listo() || this.ver() === 'llaves' ? this.ver() : 'conexion'));

  /** Quién define hoy cada tema, con los ajustes de asistencia tomados del ERP (ADR-116, 117 y 119). */
  readonly rige = computed(() => {
    const c = this.ajustes()?.cuenta;
    if (!c) return [];
    const r = c.reglasSolicitudes;
    const fila = (tema: string, delErp: boolean, enElErp: string, enLaApp: string) => ({ tema, delErp, nota: delErp ? enElErp : enLaApp });
    return [
      fila('Horarios, tolerancia, feriados y reglas de descuento', true, 'Se ven en Turnos y horarios, Feriados y Tolerancias', ''),
      fila('Reglas de vacaciones', !!r?.vacaciones, '', 'Este ERP todavía no las manda'),
      fila('Reglas de anticipos y préstamos', !!r?.finanzas, '', 'Este ERP todavía no las manda'),
      fila('Reglas de horas extra', !!r?.horasExtra, '', 'Este ERP todavía no las manda'),
      fila('Documentos de la empresa', c.documentos !== null && c.documentos !== undefined, 'Se publican desde el ERP', 'Se suben en Configuración → Documentos'),
      fila('Permisos de cada rol', !!c.permisosApp, 'Recursos Humanos → Permisos de la app de asistencia', 'Configuración → Permisos'),
    ];
  });

  /** Lo mismo que la columna, para el selector que la reemplaza en pantallas angostas. */
  readonly opcionesNav = computed(() =>
    this.grupos().map((g) => ({ label: g.titulo, items: g.items.map((i) => ({ label: i.nombre, value: i.id })) })),
  );

  /**
   * El aviso de arriba: si el ERP no responde se dice una sola vez, con el
   * motivo, en lugar de repetirlo en cada apartado.
   */
  readonly aviso = computed<{ titulo: string; detalle: string } | null>(() => {
    const e = this.estado();
    if (!e?.configurado) return null;
    const espera = e.activa
      ? 'Lo que hay que mandar queda en espera y sale solo cuando el ERP vuelva a responder. La app sigue calculando con lo que ya tiene.'
      : 'La integración está apagada: la app no manda ni trae nada.';
    const err = this.errorConexion();
    if (err) return { titulo: 'El ERP no responde', detalle: `${this.frase(err)}. ${espera}` };
    if (!e.activa) return null;
    const pausa = [this.marcas(), this.asistencia(), this.permisos(), this.vacaciones()]
      .map((x) => x?.trabajador)
      .find((t) => t?.pausaHasta);
    if (pausa?.pausaHasta) {
      return { titulo: `El ERP no responde: se vuelve a probar a las ${this.hora(pausa.pausaHasta)}`, detalle: `${this.frase(pausa.ultimoError ?? 'Sin respuesta')}. ${espera}` };
    }
    const consulta = this.ajustes()?.ultimaConsulta;
    if (e.ajustes && consulta && !consulta.ok) {
      return {
        titulo: `La última consulta de los ajustes al ERP falló (${this.fechaHora(consulta.consultado)})`,
        detalle: `${this.frase(consulta.error ?? 'Sin respuesta')}. Se vuelve a intentar sola cada 5 minutos; mientras, la app calcula con la copia que tiene.`,
      };
    }
    const u = e.ultimaAutomatica;
    if (e.automatico && u && !u.ok) {
      return {
        titulo: `La última vez que se trajeron los datos de las personas falló (${this.fechaHora(u.cuando)})`,
        detalle: `${this.frase(u.error ?? 'Sin respuesta')}. Se vuelve a intentar sola cada 15 minutos.`,
      };
    }
    return null;
  });

  constructor() {
    this.ruta.queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => {
      const v = q.get('ver') as Apartado | null;
      this.ver.set(v && APARTADOS.includes(v) ? v : 'conexion');
    });
  }

  async ngOnInit(): Promise<void> {
    void this.cargarLlaves();
    await this.cargar();
  }

  irA(id: Apartado): void {
    this.ver.set(id);
    void this.router.navigate([], { relativeTo: this.ruta, queryParams: { ver: id === 'conexion' ? null : id }, queryParamsHandling: 'merge' });
  }

  /** Las llaves las maneja su componente; acá solo cuántas hay, para la columna. */
  async cargarLlaves(): Promise<void> {
    try {
      const r = await this.api.get<{ llaves: Array<{ estado: string; ultimoUso: string | null }> }>('/integraciones/llaves');
      const activas = r.llaves.filter((l) => l.estado === 'activa');
      const usos = activas.map((l) => l.ultimoUso).filter((x): x is string => !!x).sort();
      this.llaves.set({ activas: activas.length, ultimoUso: usos.at(-1) ?? null });
    } catch {
      this.llaves.set(null);
    }
  }

  private lineaConexion(): Linea {
    const e = this.estado();
    if (!e) return { linea: 'Leyendo…', estado: 'off' };
    if (!e.configurado) return { linea: 'Sin configurar', estado: 'off' };
    if (this.errorConexion()) return { linea: 'Sin respuesta', estado: 'aviso' };
    if (!e.compania) return { linea: 'Falta elegir la compañía', estado: 'aviso' };
    if (!this.companiaExiste()) return { linea: 'La compañía no existe en el ERP', estado: 'aviso' };
    return e.activa ? { linea: `Prendida · ${e.compania}`, estado: 'ok' } : { linea: `Apagada · ${e.compania}`, estado: 'off' };
  }

  /** La línea de algo que la app manda: apagado, con error, en pausa, por mandar o al día. */
  private lineaEnvio(
    prendido: boolean,
    x: { errores: number; trabajador: { pausaHasta: string | null } } | null,
    pendientes: number,
    alDia: string,
  ): Linea {
    if (!this.estado()?.activa) return { linea: 'Integración apagada', estado: 'off' };
    if (!prendido) return { linea: 'Apagado', estado: 'off' };
    if (!x) return { linea: 'Leyendo…', estado: 'off' };
    if (x.errores) return { linea: `${this.num(x.errores)} con error`, estado: 'mal' };
    if (x.trabajador.pausaHasta) return { linea: `En pausa hasta las ${this.hora(x.trabajador.pausaHasta)}`, estado: 'aviso' };
    if (pendientes) return { linea: `${this.num(pendientes)} por mandar`, estado: 'ok' };
    return { linea: alDia, estado: 'ok' };
  }

  hora(iso: string): string {
    return formatDate(iso, 'HH:mm', 'en-US');
  }

  fechaHora(iso: string | null): string {
    return iso ? formatDate(iso, 'dd/MM HH:mm', 'en-US') : '—';
  }

  /** Sin el punto final, para seguir la frase. */
  private frase(texto: string): string {
    return texto.trim().replace(/\.+$/, '');
  }

  ngOnDestroy(): void {
    if (this.refresco) clearTimeout(this.refresco);
    if (this.refrescoAsistencia) clearTimeout(this.refrescoAsistencia);
  }

  async cargar(): Promise<void> {
    try {
      this.estado.set(await this.api.get<EstadoErp>('/integraciones/erpnext'));
      if (this.estado()?.configurado) await this.probar(true);
      if (this.listo()) {
        await Promise.all([
          // Emparejar lee al ERP en vivo: si no responde, se dice en el aviso y no con otro error.
          this.errorConexion() ? Promise.resolve() : this.cargarPersonas(),
          this.cargarEnvios(),
          this.cargarMarcas(),
          this.cargarAsistencia(),
          this.cargarAjustes(),
          this.cargarAsuetos(),
          this.cargarColectivas(),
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
    const fallaba = this.errorConexion() !== null;
    try {
      this.prueba.set(await this.api.post<PruebaErp>('/integraciones/erpnext/probar', {}));
      this.errorConexion.set(null);
      if (!callada) this.toast.add({ severity: 'success', summary: 'El ERP responde', detail: `Conectado como ${this.prueba()!.usuario}` });
      // Volvió a responder: se lee lo que no se pudo leer (emparejar) sin recargar la pantalla.
      if (!callada && fallaba && this.listo() && !this.personas()) void this.cargarPersonas();
    } catch (e) {
      this.prueba.set(null);
      this.errorConexion.set(e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'No hubo respuesta');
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
    ajustes?: boolean;
    canal?: boolean;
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
      if (cambio.canal !== undefined) {
        this.toast.add({
          severity: 'success',
          summary: cambio.canal ? 'Canal de personas prendido' : 'Canal de personas apagado',
          detail: cambio.canal
            ? 'En la próxima vuelta se traen del ERP la foto, el carnet, el teléfono, los contactos, el organigrama y los otros cargos'
            : 'Los datos vienen de la ficha del ERP como antes, y los cargos se vuelven a editar en la app',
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
    return f.cambios.some((c) => c.regla !== 'cargo_fuera' && c.regla !== 'cargo_conflicto') || f.alErp.length > 0;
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

  // ---------- asuetos del Calendario del ERP (ADR-123) ----------

  async cargarAsuetos(): Promise<void> {
    try {
      this.asuetos.set(await this.api.get<AsuetosResumen>('/integraciones/erpnext/asuetos'));
    } catch (e) {
      this.error(e, 'No se pudo leer la lista de asuetos');
    }
  }

  async cargarColectivas(): Promise<void> {
    try {
      this.colectivas.set(await this.api.get<ColectivasResumen>('/integraciones/erpnext/colectivas'));
    } catch (e) {
      this.error(e, 'No se pudo leer la lista de vacaciones colectivas');
    }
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
          : { severity: 'warn', summary: 'Hay diferencias entre la app y el ERP', detail: 'Están en Control de cada noche' },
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
