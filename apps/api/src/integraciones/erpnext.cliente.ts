import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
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
 * Cliente de la API REST de ERPNext (Frappe). Se autentica con la clave de un
 * usuario de integracion (`Authorization: token clave:secreto`). En esta fase
 * solo lee: no crea ni cambia nada en el ERP.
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

  private async pedir<T>(ruta: string, params?: Record<string, string>): Promise<T> {
    if (!this.configurado) {
      throw new ServiceUnavailableException('El ERP no esta configurado en el servidor (ERP_URL, ERP_API_KEY, ERP_API_SECRET)');
    }
    const url = new URL(config.erp.url + ruta);
    for (const [k, v] of Object.entries(params ?? {})) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          Authorization: `token ${config.erp.apiKey}:${config.erp.apiSecret}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(ESPERA_MS),
      });
    } catch (e) {
      this.log.warn(`Sin respuesta del ERP en ${url.pathname}: ${(e as Error).message}`);
      throw new BadGatewayException('El ERP no responde');
    }
    if (res.status === 401 || res.status === 403) {
      throw new BadGatewayException('El ERP rechazo la clave de integracion');
    }
    if (!res.ok) {
      this.log.warn(`El ERP respondio ${res.status} en ${url.pathname}`);
      throw new BadGatewayException(`El ERP respondio con error ${res.status}`);
    }
    return (await res.json()) as T;
  }
}
