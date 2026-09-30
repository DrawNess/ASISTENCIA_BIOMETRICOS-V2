import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { CAMPOS_CONTACTO_ERP, type CampoContactoErp, type ContactoErp } from '@asistencia/domain';
import { config } from '../config';

/** Un empleado del ERP con los campos que usa la integracion (ADR-047). */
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
  gender: string | null;
  marital_status: string | null;
  cell_number: string | null;
  personal_email: string | null;
  company_email: string | null;
  current_address: string | null;
  person_to_be_contacted: string | null;
  emergency_phone_number: string | null;
  relation: string | null;
  bank_name: string | null;
  bank_ac_no: string | null;
  employment_type: string | null;
  custom_gx_basic_salary: number | null;
  custom_gx_area: string | null;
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
  'gender',
  'marital_status',
  'cell_number',
  'personal_email',
  'company_email',
  'current_address',
  'person_to_be_contacted',
  'emergency_phone_number',
  'relation',
  'bank_name',
  'bank_ac_no',
  'employment_type',
  'custom_gx_basic_salary',
  'custom_gx_area',
];

const ESPERA_MS = 15_000;

/**
 * Un error del ERP. `permanente`: el ERP rechazo el dato (validacion, no
 * existe): reintentar no sirve. Si no, es de red, del servidor o de la clave,
 * y se reintenta (ADR-048).
 */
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
 * Cliente de la API REST de ERPNext (Frappe). Se autentica con la clave de un
 * usuario de integracion (`Authorization: token clave:secreto`). Lee
 * empleados y companias; lo unico que escribe es el contacto del empleado
 * (fase 1b, ADR-048).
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
    return r.data;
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

  private async pedir<T>(
    ruta: string,
    params?: Record<string, string>,
    envio?: { metodo: 'PUT' | 'POST'; cuerpo: unknown },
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
          ...(envio ? { 'Content-Type': 'application/json' } : {}),
        },
        body: envio ? JSON.stringify(envio.cuerpo) : undefined,
        signal: AbortSignal.timeout(ESPERA_MS),
      });
    } catch (e) {
      this.log.warn(`Sin respuesta del ERP en ${url.pathname}: ${(e as Error).message}`);
      throw new ErrorDelErp('El ERP no responde', null, false);
    }
    if (res.status === 401 || res.status === 403) {
      throw new ErrorDelErp('El ERP rechazo la clave de integracion', res.status, false);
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
