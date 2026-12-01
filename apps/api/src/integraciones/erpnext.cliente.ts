import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { CAMPOS_CONTACTO_ERP, CAMPOS_ERP_SENSIBLES, conValorEnErp, type CampoContactoErp, type ContactoErp, type DiaDiarioErp, type PersonaCanal, type PropuestaSanciones } from '@asistencia/domain';
import { config } from '../config';

/** El metodo del ERP que publica los dias con tolerancia (ADR-134). */
export const METODO_TOLERANCIAS_DIA = 'gemmatex_inventory.rrhh.tolerance_days.integration_tolerance_days';

/**
 * Un empleado del ERP con lo que la app usa (ADR-047, ADR-055). Solo esto se
 * pide: CI, banco, cuenta, direccion, estado civil, correo personal, genero,
 * contrato y sueldo se quedan en el ERP. El sueldo y el expediente se leen de
 * a una persona y al momento (`planillaDe`, `requisitosDe`), sin guardarse.
 */
export interface EmpleadoErpDto {
  name: string;
  employee_name: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  status: string | null;
  company: string | null;
  designation: string | null;
  date_of_joining: string | null;
  relieving_date: string | null;
  date_of_birth: string | null;
  company_email: string | null;
  cell_number: string | null;
  person_to_be_contacted: string | null;
  emergency_phone_number: string | null;
  relation: string | null;
  custom_gx_area: string | null;
  /** Si vino del canal de personas (2026-11-21): todo lo que manda el ERP de esa persona. */
  canal?: PersonaCanal;
}

const CAMPOS_EMPLEADO: Array<keyof EmpleadoErpDto> = [
  'name',
  'employee_name',
  'first_name',
  'middle_name',
  'last_name',
  'status',
  'company',
  'designation',
  'date_of_joining',
  'relieving_date',
  'date_of_birth',
  'company_email',
  'cell_number',
  'person_to_be_contacted',
  'emergency_phone_number',
  'relation',
  'custom_gx_area',
];

/** Sueldo y aportes: solo para mostrarlos al dueno o al admin, al momento (ADR-055). */
const CAMPOS_PLANILLA = [
  'custom_gx_basic_salary',
  'custom_gx_seniority_bonus',
  ...['solidarity', 'labor', 'health', 'housing', 'employer_solidarity', 'risk'].flatMap((k) => [
    `custom_gx_${k}_enabled`,
    `custom_gx_${k}_rate`,
  ]),
];

const ESPERA_MS = 15_000;
/** Una tanda de 100 marcas corre las validaciones del ERP una por una: se le da mas tiempo. */
const ESPERA_TANDA_MS = 90_000;

/** Lo que responde el control diario (contrato E8): una fila mala vuelve en `errors` y no frena a las demas. */
export interface RespuestaDiarioErp {
  created: number;
  updated: number;
  unchanged: number;
  removed: number;
  errors: Array<{ employee: string; attendance_date: string; error: string }>;
}

/** Una boleta de pago del ERP (Salary Slip), con lo que muestra el historial de pagos. */
export interface BoletaErp {
  name: string;
  start_date: string;
  end_date: string;
  posting_date: string;
  /** Total ganado. */
  gross_pay: number;
  total_deduction: number;
  /** Liquido pagable. */
  net_pay: number;
}

/** Un dia calculado para el ERP: una Attendance confirmada (ADR-050). */
export interface AsistenciaDocErp {
  doctype: 'Attendance';
  employee: string;
  attendance_date: string;
  company: string;
  status: 'Present' | 'Absent';
  in_time?: string;
  out_time?: string;
  working_hours?: number;
  late_entry?: 0 | 1;
  early_exit?: 0 | 1;
  docstatus: 1;
}

/** Una marca para el ERP: un Employee Checkin (ADR-049). */
export interface CheckinErp {
  doctype: 'Employee Checkin';
  employee: string;
  time: string;
  device_id: string;
  skip_auto_attendance: 1;
  /** Solo las marcas de afuera, desde el celular (ADR-066). La foto no va al ERP. */
  latitude?: number;
  longitude?: number;
}

/** El valor del dia de una persona en la boleta del mes (ADR-068). */
export interface ValorDiaErp {
  /** Haber basico mensual. */
  basic: number;
  /** Bono de antiguedad del mes completo. */
  seniority: number;
  /** (basico + antiguedad) / 30, al centavo. */
  day_value: number;
}

/** Un anticipo como lo cuenta el ERP (ADR-068, contrato E2). */
export interface EstadoAdelantoErp {
  docstatus: number;
  status: string | null;
  amount: number;
  /** Lo que dijo contabilidad: 'Por aprobar', 'Aprobado', 'Observado' o 'Rechazado'. */
  finance: string | null;
  note: string | null;
  paid: number;
  /** Fecha real del pago (YYYY-MM-DD). */
  paid_on: string | null;
  payment: string | null;
  /**
   * El pago de Tesoreria con su asiento (ADR-101): el documento, el comprobante (CE), la caja o el
   * banco y el Nº de la transferencia (null en efectivo sin referencia). Un ERP de antes no lo da.
   */
  payment_detail?: {
    document: string | null;
    voucher: string | null;
    date: string | null;
    amount: number | null;
    paid_from: string | null;
    /** El nombre corto de la caja o el banco ("BANCO FIE"), para la persona; paid_from es la cuenta entera. */
    paid_from_label?: string | null;
    paid_from_type: 'Bank' | 'Cash' | null;
    reference_no: string | null;
  } | null;
  /** Devoluciones en caja o banco, cada una con su comprobante (`voucher`: el CE o CI, ADR-101). */
  returns: Array<{ document: string; date: string; amount: number; voucher?: string | null }>;
  returned: number;
  /** Cuotas descontadas en boletas confirmadas; `posted` si el asiento de la planilla ya la cobro (`voucher`: el CT, ADR-101). */
  payroll: Array<{ slip: string; additional_salary: string; month: string; date: string; amount: number; posted: boolean; voucher?: string | null }>;
  /** El plan del prestamo; `next`, la proxima cuota por descontar (null sin saldo, ADR-101). */
  plan?: { next?: { month: string; amount: number } | null } | null;
  discounted: number;
  claimed: number;
  balance: number;
}

/**
 * Un error del ERP. `permanente`: el ERP rechazo el dato (validacion, no
 * existe): reintentar no sirve. Si no, es de red, del servidor o de la clave,
 * y se reintenta (ADR-048).
 */
/** Las horas extra aprobadas de una persona en un mes, como las recibe el ERP (ADR-070, contrato E6). */
export interface HorasExtraErp {
  /** Horas ponderadas para la boleta: laborables x1, descanso y feriados x recargo / 2 (el ERP paga al doble). */
  hours: number;
  /** Horas reales, para la planilla del Ministerio. */
  real_hours: number;
  /** `origin` (ADR-136): 'pedido' (la pidio la persona), 'fuera_horario' (la decidio el jefe o RR.HH.) o 'rrhh' (la registro RR.HH.). */
  lines: Array<{ date: string; hours: number; kind: string; factor: number; reason: string; origin?: string }>;
}

/** Lo que el ERP responde por persona al recibir horas extra (contrato E6). */
export type RespuestaHorasExtraErp = 'ok' | 'boleta_confirmada' | 'sin_estructura';

/**
 * Las horas sin goce del mes de una persona (contrato E7, ADR-096): un permiso
 * sin goce por horas por linea. `hours` es la suma de las lineas; los cruces
 * (dia 31, dias ya sin goce) los aplica la boleta.
 */
export interface HorasSinGoceErp {
  hours: number;
  /** `paid: true`: permiso por horas con goce; se registra en la planilla y no descuenta (no suma en `hours`). */
  lines: Array<{ date: string; from: string; to: string; hours: number; reason: string; permit: string; paid?: boolean }>;
}

/**
 * Dias de vacacion cambiados por descuentos en un acuerdo del ERP (ADR-112). Solo
 * `status` "Vigente" resta; Anulado, Desactualizado o Rechazado ya no.
 */
export interface CanjeVacacionErp {
  agreement: string;
  employee: string;
  days: number;
  date: string;
  month: string;
  status: string;
}

/** Los atrasos y las inasistencias del mes de una persona, como propuesta (ADR-112; el E8 del ERP). */
export type SancionesErp = PropuestaSanciones;

export class ErrorDelErp extends BadGatewayException {
  constructor(
    mensaje: string,
    readonly estadoHttp: number | null,
    readonly permanente: boolean,
  ) {
    super(mensaje);
  }
}

/**
 * Si el ERP respondio que no tiene ese metodo (un ERP sin esa parte de
 * gemmatex_inventory). Cualquier otro error, aunque venga con el mismo 417
 * (una validacion dentro del metodo), no lo es: con plata de por medio no se
 * cae callado a la cuenta de antes (ADR-068).
 */
export function sinMetodo(e: unknown): boolean {
  if (!(e instanceof ErrorDelErp) || (e.estadoHttp !== 404 && e.estadoHttp !== 417)) return false;
  return /failed to get method|fallo al obtener el m[eé]todo|has no attribute|no module named/i.test(e.message);
}

/**
 * Cliente de la API REST de ERPNext (Frappe). Se autentica con la clave de un
 * usuario de integracion (`Authorization: token clave:secreto`). Lee
 * empleados y companias; escribe el contacto del empleado (fase 1b, ADR-048),
 * crea o borra sus marcas (Employee Checkin, fase 2, ADR-049), crea o anula
 * su asistencia de cada dia (Attendance, fase 3, ADR-050) y sus licencias
 * (Leave Application, fase 4, ADR-051), con los tipos de licencia y las
 * listas de feriados que hacen falta.
 */
@Injectable()
export class ErpnextCliente {
  private readonly log = new Logger('ERPNext');

  /** Hay direccion y clave en el servidor. */
  get configurado(): boolean {
    return !!(config.erp.url && config.erp.apiKey && config.erp.apiSecret);
  }

  /** Solo el host, para mostrar en pantalla sin la clave. */
  get host(): string | null {
    if (!config.erp.url) return null;
    try {
      return new URL(config.erp.url).host;
    } catch {
      return config.erp.url;
    }
  }

  async usuarioConectado(): Promise<string> {
    const r = await this.pedir<{ message: string }>('/api/method/frappe.auth.get_logged_user');
    return r.message;
  }

  async companias(): Promise<string[]> {
    const r = await this.pedir<{ data: Array<{ name: string }> }>('/api/resource/Company', {
      fields: JSON.stringify(['name']),
      limit_page_length: '0',
    });
    return r.data.map((c) => c.name);
  }

  /** Todos los empleados de la compania (activos y no), con los datos de la ficha. */
  async empleados(compania: string): Promise<EmpleadoErpDto[]> {
    const r = await this.pedir<{ data: EmpleadoErpDto[] }>('/api/resource/Employee', {
      fields: JSON.stringify(CAMPOS_EMPLEADO),
      filters: JSON.stringify([['company', '=', compania]]),
      order_by: 'name asc',
      limit_page_length: '0',
    });
    // Una compania que el ERP no tiene no da error: vuelve vacia, y la app creeria que nadie esta en el ERP y
    // anularia todo lo mandado (2026-10-21: 9.934 dias, con la compania ya renombrada en el ERP). Asi falla y frena.
    if (!r.data.length && !(await this.companias()).includes(compania)) {
      throw new ErrorDelErp(`La compañía «${compania}» no existe en el ERP: elige la correcta en Configuración → Integraciones`, 404, true);
    }
    return r.data;
  }

  /** Sueldo y aportes de UN empleado, al momento (no se guardan). null si no existe. */
  async planillaDe(empleado: string): Promise<Record<string, unknown> | null> {
    const filas = await this.lista<Record<string, unknown>>('Employee', CAMPOS_PLANILLA, [['name', '=', empleado]], 1);
    return filas[0] ?? null;
  }

  /**
   * Que datos sensibles tiene el ERP de estas personas (ADR-055): por cada
   * una, los campos con valor. El valor no sale de aca.
   */
  async sensiblesEnErp(empleados: string[]): Promise<Map<string, Set<string>>> {
    if (!empleados.length) return new Map();
    const filas = await this.lista<Record<string, unknown>>('Employee', ['name', ...CAMPOS_ERP_SENSIBLES], [['name', 'in', empleados]]);
    return new Map(filas.map((f) => [String(f.name), conValorEnErp(f)]));
  }

  /** El kardex del ERP de UN empleado (JSON), al momento: de el se usa solo el estado de los requisitos. */
  async kardexDe(empleado: string): Promise<string | null> {
    const filas = await this.lista<{ custom_gx_kardex: string | null }>('Employee', ['custom_gx_kardex'], [['name', '=', empleado]], 1);
    return filas[0]?.custom_gx_kardex ?? null;
  }

  /** El contacto que tiene hoy un empleado en el ERP, o null si ya no existe. */
  async contactoDe(empleado: string): Promise<Partial<Record<CampoContactoErp, string | null>> | null> {
    const r = await this.pedir<{ data: Array<Partial<Record<CampoContactoErp, string | null>>> }>('/api/resource/Employee', {
      fields: JSON.stringify(CAMPOS_CONTACTO_ERP),
      filters: JSON.stringify([['name', '=', empleado]]),
      limit_page_length: '1',
    });
    return r.data[0] ?? null;
  }

  /**
   * Escribe el contacto en el empleado del ERP. Solo esos campos: nunca los
   * `custom_gx_*` ni el usuario. El ERP corre sus validaciones al guardar.
   */
  async actualizarContacto(empleado: string, datos: ContactoErp): Promise<void> {
    const permitidos = new Set<string>(CAMPOS_CONTACTO_ERP);
    const cuerpo = Object.fromEntries(Object.entries(datos).filter(([k]) => permitidos.has(k)));
    await this.pedir(`/api/resource/Employee/${encodeURIComponent(empleado)}`, undefined, { metodo: 'PUT', cuerpo });
  }

  /** Crea hasta 200 marcas en un solo pedido. Si una falla, el ERP no guarda ninguna. Devuelve sus nombres, en orden. */
  async crearCheckins(docs: CheckinErp[]): Promise<string[]> {
    const r = await this.pedir<{ message: string[] }>(
      '/api/method/frappe.client.insert_many',
      undefined,
      { metodo: 'POST', cuerpo: { docs } },
      ESPERA_TANDA_MS,
    );
    return r.message;
  }

  async crearCheckin(doc: CheckinErp): Promise<string> {
    const r = await this.pedir<{ data: { name: string } }>('/api/resource/Employee%20Checkin', undefined, {
      metodo: 'POST',
      cuerpo: doc,
    });
    return r.data.name;
  }

  /** La marca que ya tiene el ERP para ese empleado a esa hora, si hay. */
  async checkinExistente(empleado: string, hora: string): Promise<string | null> {
    const r = await this.pedir<{ data: Array<{ name: string }> }>('/api/resource/Employee%20Checkin', {
      fields: JSON.stringify(['name']),
      filters: JSON.stringify([
        ['employee', '=', empleado],
        ['time', '=', hora],
      ]),
      limit_page_length: '1',
    });
    return r.data[0]?.name ?? null;
  }

  /** Borra una marca del ERP, si sigue siendo de esa persona. Si ya no estaba, no es error: devuelve false. */
  async borrarCheckin(nombre: string, de: string): Promise<boolean> {
    await this.esDe('Employee Checkin', nombre, de);
    try {
      await this.pedir(`/api/resource/Employee%20Checkin/${encodeURIComponent(nombre)}`, undefined, { metodo: 'DELETE' });
      return true;
    } catch (e) {
      if (e instanceof ErrorDelErp && e.estadoHttp === 404) return false;
      throw e;
    }
  }

  /** Crea y confirma hasta 200 asistencias en un pedido. Si una falla, no guarda ninguna. */
  async crearAsistencias(docs: AsistenciaDocErp[]): Promise<string[]> {
    const r = await this.pedir<{ message: string[] }>(
      '/api/method/frappe.client.insert_many',
      undefined,
      { metodo: 'POST', cuerpo: { docs } },
      ESPERA_TANDA_MS,
    );
    return r.message;
  }

  async crearAsistencia(doc: AsistenciaDocErp): Promise<string> {
    const r = await this.pedir<{ data: { name: string } }>('/api/resource/Attendance', undefined, { metodo: 'POST', cuerpo: doc });
    return r.data.name;
  }

  /** La asistencia vigente (no anulada) de un empleado en una fecha, si hay, con quien la creo. */
  async asistenciaDe(
    empleado: string,
    fecha: string,
  ): Promise<{ name: string; owner: string; status: string; leave_application: string | null } | null> {
    const r = await this.pedir<{ data: Array<{ name: string; owner: string; status: string; leave_application: string | null }> }>('/api/resource/Attendance', {
      fields: JSON.stringify(['name', 'owner', 'status', 'leave_application']),
      filters: JSON.stringify([
        ['employee', '=', empleado],
        ['attendance_date', '=', fecha],
        ['docstatus', '<', 2],
      ]),
      limit_page_length: '1',
    });
    return r.data[0] ?? null;
  }

  /** Anula una asistencia confirmada de esa persona. Si ya estaba anulada o no existe, no es error. */
  anularAsistencia(nombre: string, de: string): Promise<void> {
    return this.anular('Attendance', nombre, de);
  }

  /**
   * Saldo de un tipo de licencia de UN empleado a una fecha, como lo calcula
   * el ERP: su asignacion menos todas las licencias del periodo (tambien las
   * futuras ya aprobadas), igual que el saldo de la app (fase 4b, ADR-056).
   */
  async saldoLicencia(empleado: string, tipo: string, fecha: string): Promise<number> {
    const r = await this.pedir<{ message: number | null }>(
      '/api/method/hrms.hr.doctype.leave_application.leave_application.get_leave_balance_on',
      { employee: empleado, leave_type: tipo, date: fecha, consider_all_leaves_in_the_allocation_period: '1' },
    );
    return Number(r.message ?? 0);
  }

  /**
   * El total ganado de las ultimas boletas confirmadas de UN empleado, de la
   * mas nueva a la mas vieja (fase 7, ADR-059). Al momento, sin guardarse.
   */
  async boletasDe(empleado: string, cuantas: number): Promise<number[]> {
    const filas = await this.lista<{ gross_pay: number | null }>(
      'Salary Slip',
      ['gross_pay'],
      [
        ['employee', '=', empleado],
        ['docstatus', '=', 1],
      ],
      cuantas,
      'start_date desc',
    );
    return filas.map((f) => Number(f.gross_pay ?? 0));
  }

  /**
   * El historial de pagos de UN empleado: sus boletas confirmadas (Salary
   * Slip), de la mas nueva a la mas vieja. Al momento, sin guardarse
   * (ADR-055): lo ven la persona y el admin.
   */
  async historialBoletas(empleado: string, cuantas = 12): Promise<BoletaErp[]> {
    return this.lista<BoletaErp>(
      'Salary Slip',
      ['name', 'start_date', 'end_date', 'posting_date', 'gross_pay', 'total_deduction', 'net_pay'],
      [
        ['employee', '=', empleado],
        ['docstatus', '=', 1],
      ],
      cuantas,
      'start_date desc',
    );
  }

  /**
   * Las boletas sin anular de un mes de estos empleados (ADR-061): a una
   * boleta confirmada ya no se le puede sumar un descuento.
   */
  async boletasDelMes(
    empleados: string[],
    desde: string,
    hasta: string,
  ): Promise<
    Array<{
      name: string;
      employee: string;
      docstatus: number;
      custom_gx_days_paid?: number | null;
      custom_gx_unpaid_days?: number | null;
      custom_gx_unpaid_hours?: number | null;
    }>
  > {
    if (!empleados.length) return [];
    const filtros = [
      ['employee', 'in', empleados],
      ['start_date', '<=', hasta],
      ['end_date', '>=', desde],
      ['docstatus', '<', 2],
    ];
    // Los dias pagados, los sin goce (ADR-068) y las horas sin goce (ADR-096) que resto la
    // planilla, para compararlos con los de la app. Un ERP sin esos campos: los que tenga.
    const campos = [
      ['name', 'employee', 'docstatus', 'custom_gx_days_paid', 'custom_gx_unpaid_days', 'custom_gx_unpaid_hours'],
      ['name', 'employee', 'docstatus', 'custom_gx_days_paid', 'custom_gx_unpaid_days'],
      ['name', 'employee', 'docstatus'],
    ];
    for (const [i, c] of campos.entries()) {
      try {
        return await this.lista('Salary Slip', c, filtros);
      } catch (e) {
        if (!(e instanceof ErrorDelErp && e.permanente) || i === campos.length - 1) throw e;
      }
    }
    return [];
  }

  /**
   * Las suspensiones del modulo de disciplina del ERP que se cruzan con el
   * periodo (ADR-068, `gemmatex_inventory.rrhh.discipline.integration_suspensions`):
   * dias sin goce que no son falta. Un ERP sin ese metodo no tiene ninguna.
   */
  async suspensiones(desde: string, hasta: string): Promise<Array<{ employee: string; from_date: string; to_date: string; name: string }>> {
    try {
      const r = await this.pedir<{ message: Array<{ employee: string; from_date: string; to_date: string; name: string }> | null }>(
        '/api/method/gemmatex_inventory.rrhh.discipline.integration_suspensions',
        { start: desde, end: hasta },
      );
      return r.message ?? [];
    } catch (e) {
      if (sinMetodo(e)) return [];
      throw e;
    }
  }

  /**
   * De estos Salarios Adicionales, los que ya estan en una boleta confirmada:
   * la boleta, su fecha y si tuvo Entrada de Nomina (si la tuvo, el ERP ya
   * cuenta ese descuento como devolucion del anticipo).
   */
  async adicionalesEnBoleta(adicionales: string[]): Promise<Map<string, { boleta: string; fecha: string; conNomina: boolean }>> {
    if (!adicionales.length) return new Map();
    const filas = await this.lista<{ name: string; additional_salary: string; posting_date: string; payroll_entry: string | null }>(
      'Salary Slip',
      ['name', '`tabSalary Detail`.additional_salary', 'posting_date', 'payroll_entry'],
      [
        ['Salary Detail', 'additional_salary', 'in', adicionales],
        ['docstatus', '=', 1],
      ],
    );
    return new Map(filas.map((f) => [f.additional_salary, { boleta: f.name, fecha: f.posting_date, conNomina: !!f.payroll_entry }]));
  }

  /**
   * Quienes tienen un cargo en el ERP, activos (ADR-102): a quien va la carta
   * de un anticipo ("Jefe de RRHH"). El nombre del cargo lo puede cambiar
   * RR.HH. en el ERP: quien llama decide que hacer con cero o con varios.
   */
  async empleadosConCargo(cargo: string): Promise<Array<{ name: string; employee_name: string }>> {
    return this.lista<{ name: string; employee_name: string }>(
      'Employee',
      ['name', 'employee_name'],
      [
        ['designation', '=', cargo],
        ['status', '=', 'Active'],
      ],
    );
  }

  /**
   * El carnet de una persona del ERP, para la carta de su anticipo (ADR-102):
   * el numero (employee_number) y la extension (custom_gx_ci_place), que se
   * agrega solo si el numero no la trae, como el Kardex del ERP. null si no lo
   * tiene. Es un dato personal: no va a los logs ni a los avisos.
   */
  async carnet(empleado: string): Promise<string | null> {
    let fila: { employee_number?: string | null; custom_gx_ci_place?: string | null } | undefined;
    try {
      [fila] = await this.lista<{ employee_number?: string | null; custom_gx_ci_place?: string | null }>(
        'Employee',
        ['employee_number', 'custom_gx_ci_place'],
        [['name', '=', empleado]],
      );
    } catch (e) {
      // Un ERP sin el campo de la extension: el numero solo.
      if (!(e instanceof ErrorDelErp) || !/custom_gx_ci_place|field|column|campo/i.test(e.message)) throw e;
      [fila] = await this.lista<{ employee_number?: string | null }>('Employee', ['employee_number'], [['name', '=', empleado]]);
    }
    const numero = fila?.employee_number?.trim();
    if (!numero) return null;
    const lugar = fila?.custom_gx_ci_place?.trim().toUpperCase();
    return lugar && !numero.toUpperCase().includes(lugar) ? `${numero} ${lugar}` : numero;
  }

  /**
   * RRHH responde lo que Tesoreria observo en un anticipo (ADR-068, ADR-101,
   * contrato E3): el anticipo vuelve a Tesoreria ("Aprobado") con la respuesta;
   * un ERP de antes lo volvia a "Por aprobar". Devuelve como queda. Lo revisa
   * por la solicitud; la misma respuesta otra vez no cambia nada. Con un ERP
   * sin el metodo, `sinMetodo(error)`.
   */
  async responderObservacion(nombre: string, solicitud: number, respuesta: string, quien: string): Promise<string | null> {
    const r = await this.pedir<{ message?: { finance?: string | null } | null }>('/api/method/gemmatex_inventory.staff_advances.integration_answer', undefined, {
      metodo: 'POST',
      cuerpo: { name: nombre, request: String(solicitud), answer: respuesta, by: quien.slice(0, 140) },
    });
    // Desde ADR-101 vuelve a "Aprobado" (otra vez en Tesoreria); un ERP de antes no dice nada.
    return r?.message?.finance ?? null;
  }

  /**
   * El valor del dia de cada persona en la boleta del mes (ADR-068), con el
   * bono de antiguedad del mes completo como lo paga la planilla:
   * `gemmatex_inventory.rrhh.payroll.api.integration_day_values`. Quien no
   * esta no tiene boleta ese mes. null si ese ERP no tiene el metodo.
   */
  async valoresDelDia(anio: number, mes: number): Promise<Map<string, ValorDiaErp> | null> {
    try {
      const r = await this.pedir<{ message: Record<string, ValorDiaErp> | null }>(
        '/api/method/gemmatex_inventory.rrhh.payroll.api.integration_day_values',
        { year: String(anio), month: String(mes) },
      );
      return new Map(Object.entries(r.message ?? {}));
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /**
   * Las horas extra aprobadas de un mes, por persona (ADR-070, contrato E6,
   * `gemmatex_inventory.rrhh.payroll.api.integration_overtime`). Cada envio
   * reemplaza el mes de esa persona en el ERP (su registro "Gemmatex
   * Overtime"); una boleta en borrador se recalcula sola y una confirmada no
   * se toca ('boleta_confirmada'). 'sin_estructura': el ERP las guardo, pero
   * a la persona le falta el haber basico o la fecha de ingreso. Un dato
   * invalido (dia fuera del mes, horas fuera de rango) rechaza todo el
   * envio, por eso se manda de a una persona. null si ese ERP no tiene el metodo.
   */
  async mandarHorasExtra(anio: number, mes: number, horas: Record<string, HorasExtraErp>): Promise<Record<string, RespuestaHorasExtraErp> | null> {
    try {
      const r = await this.pedir<{ message: Record<string, RespuestaHorasExtraErp> | null }>(
        '/api/method/gemmatex_inventory.rrhh.payroll.api.integration_overtime',
        undefined,
        { metodo: 'POST', cuerpo: { year: anio, month: mes, hours: horas } },
      );
      return r.message ?? {};
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /**
   * Las horas sin goce del mes (contrato E7 con
   * `gemmatex_inventory.rrhh.payroll.api.integration_unpaid_hours`, ADR-096):
   * por persona, el mes entero; cada envio reemplaza el anterior y `hours` 0 lo
   * deja vacio. Con un ERP sin ese metodo, null.
   */
  async mandarHorasSinGoce(anio: number, mes: number, horas: Record<string, HorasSinGoceErp>): Promise<Record<string, RespuestaHorasExtraErp> | null> {
    try {
      const r = await this.pedir<{ message: Record<string, RespuestaHorasExtraErp> | null }>(
        '/api/method/gemmatex_inventory.rrhh.payroll.api.integration_unpaid_hours',
        undefined,
        { metodo: 'POST', cuerpo: { year: anio, month: mes, hours: horas } },
      );
      return r.message ?? {};
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /**
   * Los atrasos y las inasistencias del mes como propuesta (ADR-112, el contrato E8 del ERP:
   * `gemmatex_inventory.rrhh.payroll.api.integration_penalties`): por persona, cada envio
   * reemplaza su mes y 0 lo deja en cero. El ERP crea y ajusta el Additional Salary segun lo
   * que RR.HH. acuerde. Con `{}` no cambia nada: sirve para saber si el ERP lo tiene. null si
   * ese ERP no tiene el metodo.
   */
  async mandarSanciones(anio: number, mes: number, sanciones: Record<string, SancionesErp>): Promise<Record<string, RespuestaHorasExtraErp> | null> {
    try {
      const r = await this.pedir<{ message: Record<string, RespuestaHorasExtraErp> | null }>(
        '/api/method/gemmatex_inventory.rrhh.payroll.api.integration_penalties',
        undefined,
        { metodo: 'POST', cuerpo: { year: anio, month: mes, penalties: sanciones } },
      );
      return r.message ?? {};
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /**
   * Los dias de vacacion cambiados por descuentos en los acuerdos del ERP (ADR-112,
   * `integration_vacation_exchanges`), de cualquier estado. null si ese ERP no tiene el metodo.
   */
  async canjesDeVacaciones(): Promise<CanjeVacacionErp[] | null> {
    try {
      const r = await this.pedir<{ message: CanjeVacacionErp[] | null }>('/api/method/gemmatex_inventory.rrhh.payroll.api.integration_vacation_exchanges');
      return r.message ?? [];
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /**
   * El control diario (contrato E8, ADR-107,
   * `gemmatex_inventory.rrhh.attendance_days.integration_days`): hasta 200 dias
   * por envio y los que ya no van. Reenviar lo mismo no cambia nada en el ERP.
   * null si ese ERP no tiene el metodo.
   */
  async mandarDiario(days: DiaDiarioErp[], removed: Array<{ employee: string; attendance_date: string }>): Promise<RespuestaDiarioErp | null> {
    try {
      const r = await this.pedir<{ message: RespuestaDiarioErp | null }>(
        '/api/method/gemmatex_inventory.rrhh.attendance_days.integration_days',
        undefined,
        { metodo: 'POST', cuerpo: { days, removed } },
        ESPERA_TANDA_MS,
      );
      return { created: 0, updated: 0, unchanged: 0, removed: 0, errors: [], ...r.message };
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /**
   * El estado de los anticipos segun el ERP (ADR-068, contrato E2 con
   * `gemmatex_inventory.staff_advances.integration_status`): lo pagado, cada
   * devolucion en caja y cada cuota descontada en una boleta confirmada, y el
   * saldo. Con un ERP sin ese metodo, `sinMetodo(error)`.
   */
  async estadoAdelantos(nombres: string[]): Promise<Record<string, EstadoAdelantoErp>> {
    if (!nombres.length) return {};
    const r = await this.pedir<{ message: Record<string, EstadoAdelantoErp> | null }>(
      '/api/method/gemmatex_inventory.staff_advances.integration_status',
      { names: JSON.stringify(nombres) },
    );
    return r.message ?? {};
  }

  // ---------- genericos (fase 4, ADR-051) ----------

  /** Lista de documentos de un tipo, con los campos pedidos. */
  async lista<T>(doctype: string, campos: string[], filtros: unknown[] = [], limite = 0, orden?: string): Promise<T[]> {
    const r = await this.pedir<{ data: T[] }>(`/api/resource/${encodeURIComponent(doctype)}`, {
      fields: JSON.stringify(campos),
      filters: JSON.stringify(filtros),
      limit_page_length: String(limite),
      ...(orden ? { order_by: orden } : {}),
    });
    return r.data;
  }

  /**
   * Todos los documentos de un tipo que cumplen los filtros, de a paginas y en orden
   * fijo (para realinear lo guardado con el ERP, ADR-121). Solo los campos pedidos.
   */
  async todos<T>(doctype: string, campos: string[], filtros: unknown[] = [], pagina = 5000): Promise<T[]> {
    const salida: T[] = [];
    for (let desde = 0; ; desde += pagina) {
      const r = await this.pedir<{ data: T[] }>(
        `/api/resource/${encodeURIComponent(doctype)}`,
        {
          fields: JSON.stringify(campos),
          filters: JSON.stringify(filtros),
          limit_start: String(desde),
          limit_page_length: String(pagina),
          order_by: 'name asc',
        },
        undefined,
        120_000,
      );
      salida.push(...r.data);
      if (r.data.length < pagina) return salida;
    }
  }

  /** Cuantos documentos de un tipo cumplen los filtros (fase 6, control). */
  async cuenta(doctype: string, filtros: unknown[] = []): Promise<number> {
    const r = await this.pedir<{ message: number }>('/api/method/frappe.client.get_count', {
      doctype,
      filters: JSON.stringify(filtros),
    });
    return Number(r.message ?? 0);
  }

  /** Un documento completo (con sus tablas hijas), o null si no existe. */
  async documento<T>(doctype: string, nombre: string): Promise<T | null> {
    try {
      const r = await this.pedir<{ data: T }>(`/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(nombre)}`);
      return r.data;
    } catch (e) {
      if (e instanceof ErrorDelErp && e.estadoHttp === 404) return null;
      throw e;
    }
  }

  /** Crea un documento (con `docstatus: 1`, lo confirma). Devuelve su nombre. */
  async crear(doctype: string, doc: Record<string, unknown>): Promise<string> {
    const r = await this.pedir<{ data: { name: string } }>(`/api/resource/${encodeURIComponent(doctype)}`, undefined, {
      metodo: 'POST',
      cuerpo: { ...doc, doctype },
    });
    return r.data.name;
  }

  /**
   * Lo que la app guarda de cada envio es el nombre del documento. Si el ERP se
   * restauro o se cambio por otro, ese nombre puede ser hoy de otra persona, y
   * cambiarlo o anularlo le tocaria lo suyo (visto en desarrollo el 2026-11-16:
   * se cambiaron los dias de vacacion de otra persona). Antes de escribir se
   * comprueba de quien es. Si no existe, no hay nada que proteger.
   */
  async esDe(doctype: string, nombre: string, empleado: string): Promise<void> {
    const [doc] = await this.lista<{ name: string; employee: string | null }>(doctype, ['name', 'employee'], [['name', '=', nombre]], 1);
    if (doc && doc.employee !== empleado) {
      throw new ErrorDelErp(
        `${nombre} es de otra persona en el ERP (${doc.employee ?? 'sin persona'}), no de ${empleado}: lo guardado en la app ya no corresponde a este ERP. No se cambió nada`,
        409,
        true,
      );
    }
  }

  /**
   * Cambia campos de un documento sin confirmar. Una tabla hija que se manda reemplaza la anterior.
   * `de`: la persona de quien tiene que ser el documento (ver `esDe`).
   */
  async actualizar(doctype: string, nombre: string, campos: Record<string, unknown>, de?: string): Promise<void> {
    if (de) await this.esDe(doctype, nombre, de);
    await this.pedir(`/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(nombre)}`, undefined, {
      metodo: 'PUT',
      cuerpo: campos,
    });
  }

  /**
   * Anula un documento confirmado. Si ya estaba anulado o no existe, no es error.
   * `de`: la persona de quien tiene que ser el documento (ver `esDe`).
   */
  async anular(doctype: string, nombre: string, de?: string): Promise<void> {
    if (de) await this.esDe(doctype, nombre, de);
    try {
      await this.pedir('/api/method/frappe.client.cancel', undefined, { metodo: 'POST', cuerpo: { doctype, name: nombre } });
    } catch (e) {
      if (!(e instanceof ErrorDelErp && e.permanente)) throw e;
      const doc = await this.documento<{ docstatus: number }>(doctype, nombre);
      if (doc && doc.docstatus !== 2) throw e;
    }
  }

  /**
   * Las vacaciones colectivas aprobadas por Gerencia General en el ERP (2026-11-18,
   * `rrhh.collective_vacation.integration_collective_vacations`): todas, tambien las pasadas.
   * Con la version conocida responde `unchanged`. null si ese ERP no tiene el metodo.
   */
  async colectivas(versionConocida: string | null): Promise<Record<string, unknown> | null> {
    try {
      const r = await this.pedir<{ message: Record<string, unknown> | null }>(
        '/api/method/gemmatex_inventory.rrhh.collective_vacation.integration_collective_vacations',
        versionConocida ? { known_version: versionConocida } : undefined,
        undefined,
        ESPERA_TANDA_MS,
      );
      return r.message ?? {};
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /**
   * Los asuetos aprobados en el Calendario del ERP (2026-11-18,
   * `gemmatex_inventory.rrhh.asueto_integration.integration_asuetos`): todos, tambien los
   * pasados. Con la version que la app ya tiene, el ERP responde `unchanged`. No depende
   * de tomar los ajustes del ERP ni fija su fecha de corte. null si ese ERP no tiene el metodo.
   */
  async asuetos(versionConocida: string | null): Promise<Record<string, unknown> | null> {
    try {
      const r = await this.pedir<{ message: Record<string, unknown> | null }>(
        '/api/method/gemmatex_inventory.rrhh.asueto_integration.integration_asuetos',
        versionConocida ? { known_version: versionConocida } : undefined,
        undefined,
        ESPERA_TANDA_MS,
      );
      return r.message ?? {};
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /**
   * Las correcciones de marca de RR.HH. en el ERP (ADR-136, `Gemmatex Attendance Adjustment`):
   * la vigente de cada persona, dia y lugar. Con la version que la app ya tiene, el ERP
   * responde `unchanged`. null si ese ERP no tiene el metodo.
   */
  async correccionesAsistencia(versionConocida: string | null): Promise<Record<string, unknown> | null> {
    try {
      const r = await this.pedir<{ message: Record<string, unknown> | null }>(
        '/api/method/gemmatex_inventory.rrhh.attendance_adjustments.integration_attendance_adjustments',
        versionConocida ? { known_version: versionConocida } : undefined,
        undefined,
        ESPERA_TANDA_MS,
      );
      return r.message ?? {};
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /**
   * Los dias con tolerancia que pone RR.HH. en el ERP (ADR-134, RRHH → Configuracion →
   * Tolerancias): todos los que no estan anulados, tambien los pasados. Con la version que
   * la app ya tiene, el ERP responde `unchanged`. null si ese ERP no tiene el metodo.
   */
  async toleranciasDia(versionConocida: string | null): Promise<Record<string, unknown> | null> {
    try {
      const r = await this.pedir<{ message: Record<string, unknown> | null }>(
        `/api/method/${METODO_TOLERANCIAS_DIA}`,
        versionConocida ? { known_version: versionConocida } : undefined,
        undefined,
        ESPERA_TANDA_MS,
      );
      return r.message ?? {};
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /**
   * Los ajustes de asistencia que se configuran en el ERP (ADR-116,
   * `gemmatex_inventory.rrhh.attendance_schedules.integration_settings`). Con la
   * version que la app ya tiene, el ERP responde `unchanged` si no cambio nada.
   * null si ese ERP no tiene el metodo.
   */
  async ajustesAsistencia(versionConocida: string | null): Promise<Record<string, unknown> | null> {
    try {
      const r = await this.pedir<{ message: Record<string, unknown> | null }>(
        '/api/method/gemmatex_inventory.rrhh.attendance_schedules.integration_settings',
        versionConocida ? { known_version: versionConocida } : undefined,
        undefined,
        ESPERA_TANDA_MS,
      );
      return r.message ?? {};
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /** Le dice al ERP que la app aplico una version de los ajustes, o por que no pudo (ADR-116). */
  async acusarAjustes(version: string, ok: boolean, detalle: string): Promise<void> {
    await this.pedir(
      '/api/method/gemmatex_inventory.rrhh.attendance_schedules.integration_settings_applied',
      undefined,
      { metodo: 'POST', cuerpo: { version, ok, detail: detalle.slice(0, 300) } },
    );
  }

  /**
   * Le pide al ERP que guarde un permiso de la app para una persona (ADR-119):
   * hoy solo «marcar fuera de la oficina», que se puede cambiar en los dos
   * lados. El ERP es el dueño mientras define los permisos. Con si o no deja
   * una excepcion de esa persona; con null la borra y vuelve a lo de su rol.
   */
  async fijarPermisoApp(empleado: string, clave: string, valor: boolean | null, por: string): Promise<{ cambio: boolean; version: string | null }> {
    const r = await this.pedir<{ message?: { ok?: unknown; changed?: unknown; version?: unknown } }>(
      '/api/method/gemmatex_inventory.rrhh.app_permissions.integration_set_app_permission',
      undefined,
      { metodo: 'POST', cuerpo: { employee: empleado, key: clave, value: valor, by: por.slice(0, 140) } },
    );
    const m = r.message;
    if (!m || (m.ok !== true && m.ok !== 1)) {
      throw new ErrorDelErp('El ERP respondió algo que no se pudo leer', null, false);
    }
    return { cambio: m.changed !== false && m.changed !== 0, version: typeof m.version === 'string' ? m.version : null };
  }

  /**
   * El archivo de un documento publicado para la app (ADR-117), con la misma
   * llave. Corta si pasa del tamano maximo: nunca se guarda en memoria mas de eso.
   */
  async archivoDocumento(id: string, maxBytes: number): Promise<Buffer> {
    return this.bajarArchivo('/api/method/gemmatex_inventory.rrhh.company_documents.integration_file', { id }, maxBytes);
  }

  /**
   * El canal de personas del ERP (2026-11-21): datos de cada persona,
   * organigrama y unidades. Con la version que la app ya tiene, el ERP responde
   * `unchanged`. null si ese ERP no tiene el metodo: la app sigue leyendo Employee.
   */
  async personas(versionConocida: string | null): Promise<Record<string, unknown> | null> {
    try {
      const r = await this.pedir<{ message: Record<string, unknown> | null }>(
        '/api/method/gemmatex_inventory.rrhh.people_integration.integration_people',
        versionConocida ? { known_version: versionConocida } : undefined,
        undefined,
        ESPERA_TANDA_MS,
      );
      return r.message ?? {};
    } catch (e) {
      if (sinMetodo(e)) return null;
      throw e;
    }
  }

  /** La foto de una persona del canal (bytes). null si no tiene (404). */
  async fotoPersona(empleado: string, maxBytes: number): Promise<Buffer | null> {
    try {
      return await this.bajarArchivo('/api/method/gemmatex_inventory.rrhh.people_integration.integration_photo', { employee: empleado }, maxBytes);
    } catch (e) {
      if (e instanceof ErrorDelErp && e.estadoHttp === 404 && !sinMetodo(e)) return null;
      throw e;
    }
  }

  private async bajarArchivo(ruta: string, params: Record<string, string>, maxBytes: number): Promise<Buffer> {
    if (!this.configurado) {
      throw new ServiceUnavailableException('El ERP no esta configurado en el servidor (ERP_URL, ERP_API_KEY, ERP_API_SECRET)');
    }
    const url = new URL(config.erp.url + ruta);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Authorization: `token ${config.erp.apiKey}:${config.erp.apiSecret}` },
        signal: AbortSignal.timeout(ESPERA_TANDA_MS),
      });
    } catch (e) {
      this.log.warn(`Sin respuesta del ERP en ${url.pathname}: ${(e as Error).message}`);
      throw new ErrorDelErp('El ERP no responde', null, false);
    }
    if (res.status === 401) throw new ErrorDelErp('El ERP rechazo la clave de integracion', res.status, false);
    if (!res.ok) {
      const detalle = await this.mensajeDeError(res);
      throw new ErrorDelErp(detalle ?? `El ERP respondio con error ${res.status}`, res.status, res.status >= 400 && res.status < 500);
    }
    const declarado = Number(res.headers.get('content-length') ?? 0);
    if (declarado > maxBytes) throw new ErrorDelErp('El archivo pasa del tamaño permitido', null, true);
    const partes: Buffer[] = [];
    let total = 0;
    const lector = res.body?.getReader();
    if (!lector) return Buffer.alloc(0);
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await lector.cancel();
        throw new ErrorDelErp('El archivo pasa del tamaño permitido', null, true);
      }
      partes.push(Buffer.from(value));
    }
    return Buffer.concat(partes);
  }

  private async pedir<T>(
    ruta: string,
    params?: Record<string, string>,
    envio?: { metodo: 'PUT' | 'POST' | 'DELETE'; cuerpo?: unknown },
    esperaMs = ESPERA_MS,
  ): Promise<T> {
    if (!this.configurado) {
      throw new ServiceUnavailableException('El ERP no esta configurado en el servidor (ERP_URL, ERP_API_KEY, ERP_API_SECRET)');
    }
    const url = new URL(config.erp.url + ruta);
    for (const [k, v] of Object.entries(params ?? {})) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await fetch(url, {
        method: envio?.metodo ?? 'GET',
        headers: {
          Authorization: `token ${config.erp.apiKey}:${config.erp.apiSecret}`,
          Accept: 'application/json',
          ...(envio?.cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: envio?.cuerpo !== undefined ? JSON.stringify(envio.cuerpo) : undefined,
        signal: AbortSignal.timeout(esperaMs),
      });
    } catch (e) {
      this.log.warn(`Sin respuesta del ERP en ${url.pathname}: ${(e as Error).message}`);
      throw new ErrorDelErp('El ERP no responde', null, false);
    }
    if (res.status === 401) {
      throw new ErrorDelErp('El ERP rechazo la clave de integracion', res.status, false);
    }
    if (res.status === 403) {
      // Clave buena, pero al usuario de integracion le falta un rol (p. ej. "Expense Approver"). Se reintenta igual.
      const detalle = await this.mensajeDeError(res);
      this.log.warn(`El ERP no dejo ${envio?.metodo ?? 'GET'} ${url.pathname}: ${detalle ?? '-'}`);
      throw new ErrorDelErp(`Al usuario de integracion le falta permiso en el ERP${detalle ? `: ${detalle}` : ''}`, res.status, false);
    }
    if (!res.ok) {
      const detalle = await this.mensajeDeError(res);
      this.log.warn(`El ERP respondio ${res.status} en ${envio?.metodo ?? 'GET'} ${url.pathname}: ${detalle ?? '-'}`);
      // 4xx: el ERP rechazo el pedido (validacion, no existe). 5xx, 408 y 429: se reintenta.
      const permanente = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
      throw new ErrorDelErp(detalle ?? `El ERP respondio con error ${res.status}`, res.status, permanente);
    }
    return (await res.json()) as T;
  }

  /** El mensaje que Frappe manda en `_server_messages` o `exception`, sin HTML. */
  private async mensajeDeError(res: Response): Promise<string | null> {
    try {
      const j = (await res.json()) as { _server_messages?: string; exception?: string; message?: string };
      let m: string | null = null;
      if (j._server_messages) {
        const lista = JSON.parse(j._server_messages) as string[];
        m = lista
          .map((x) => {
            try {
              return (JSON.parse(x) as { message?: string }).message ?? x;
            } catch {
              return x;
            }
          })
          .join(' · ');
      }
      m ||= j.exception?.split('\n')[0] ?? (typeof j.message === 'string' ? j.message : null);
      return m ? m.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 500) : null;
    } catch {
      return null;
    }
  }
}
