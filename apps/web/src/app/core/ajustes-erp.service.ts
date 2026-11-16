import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from './api.service';

export interface BloqueErp {
  inicio: string;
  fin: string;
}

/** GET /config/ajustes-erp: lo que rige según el ERP (ADR-116). `activo: false` = se configura en la app. */
export interface VistaAjustesErp {
  activo: boolean;
  version?: string | null;
  recibido?: string | null;
  hoy?: string;
  ultimaConsulta?: { consultado: string; ok: boolean; error: string | null } | null;
  horarios?: Array<{ id: string; nombre: string; dias: BloqueErp[][]; personas: number; unidades: string[]; origenes: string[] }>;
  tolerancias?: Array<{
    desde: string | null;
    entradaMin: number;
    almuerzoMin: number;
    ventanaEntradaMin: number;
    ventanaAlmuerzoMin: number;
    ventanaSalidaMin: number;
    vigente: boolean;
  }>;
  feriados?: Array<{ fecha: string; nombre: string; recargo: number; unidades: string[] }>;
  reglas?: Array<{
    desde: string | null;
    minutosInasistencia: number;
    escalaAtrasos: Array<{ hasta: number | null; dias: number }>;
    sancionMedioDia: number;
    sancionDia: number;
    vigente: boolean;
  }>;
  deConfianza?: number;
}

/**
 * Si los ajustes de asistencia se configuran en el ERP (ADR-116) y qué rige.
 * Lo leen las pestañas de Configuración que quedan de solo lectura; se pide una
 * vez y se vuelve a pedir al cambiar la casilla en Integraciones.
 */
@Injectable({ providedIn: 'root' })
export class AjustesErpService {
  private readonly api = inject(ApiService);
  readonly vista = signal<VistaAjustesErp | null>(null);
  readonly activo = computed(() => this.vista()?.activo === true);
  private pedido: Promise<void> | null = null;

  cargar(deNuevo = false): Promise<void> {
    if (!this.pedido || deNuevo) {
      this.pedido = this.api
        .get<VistaAjustesErp>('/config/ajustes-erp')
        .then((v) => this.vista.set(v))
        .catch(() => this.vista.set({ activo: false }));
    }
    return this.pedido;
  }
}
