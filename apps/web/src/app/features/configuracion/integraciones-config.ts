import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { ApiService } from '../../core/api.service';

interface EstadoErp {
  configurado: boolean;
  host: string | null;
  activa: boolean;
  compania: string | null;
  companiaDelServidor: string | null;
  automatico: boolean;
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
  regla: 'erp' | 'si_vacio' | 'cargo' | 'baja';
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
    /** Lo que el ERP exige y le falta a la persona: mientras falte, rechaza el contacto. */
    faltanEnElErp: string[];
  }>;
  resumen: {
    vinculadas: number;
    conCambios: number;
    contactosAlErp: number;
    contactosQueElErpRechaza: number;
    datos: number;
    cargos: number;
    bajas: number;
    noEstanEnElErp: number;
  };
}

interface EnvioErp {
  id: number;
  tipo: string;
  erpEmpleado: string;
  ficha: string | null;
  campos: string[];
  cambiados: string[] | null;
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
  cargo: 'Cargo: arma el organigrama',
  baja: 'Baja: se desactiva',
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
 * Configuracion → Integraciones (ADR-047 y 048): conectar con ERPNext,
 * emparejar las fichas con los empleados del ERP, traer sus datos (a mano o
 * solo) y ver lo que la app manda al ERP (el contacto). Apagada, la app no
 * llama al ERP y nada cambia.
 */
@Component({
  selector: 'app-integraciones-config',
  imports: [DatePipe, FormsModule, ConfirmDialog, ButtonModule, SelectModule, CheckboxModule],
  providers: [ConfirmationService],
  templateUrl: './integraciones-config.html',
})
export class IntegracionesConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);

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

  readonly filtros = FILTROS;
  readonly reglas = REGLAS;

  readonly companias = computed(() => {
    const lista = this.prueba()?.companias ?? [];
    const actual = this.estado()?.compania;
    return actual && !lista.includes(actual) ? [actual, ...lista] : lista;
  });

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

  async cargar(): Promise<void> {
    try {
      this.estado.set(await this.api.get<EstadoErp>('/integraciones/erpnext'));
      if (this.estado()?.configurado && this.estado()?.compania) {
        await Promise.all([this.cargarPersonas(), this.cargarEnvios()]);
      }
    } catch (e) {
      this.error(e, 'No se pudo leer la integración');
    }
  }

  async probar(): Promise<void> {
    this.probando.set(true);
    try {
      this.prueba.set(await this.api.post<PruebaErp>('/integraciones/erpnext/probar', {}));
      this.toast.add({ severity: 'success', summary: 'El ERP responde', detail: `Conectado como ${this.prueba()!.usuario}` });
    } catch (e) {
      this.prueba.set(null);
      this.error(e, 'No se pudo conectar con el ERP');
    } finally {
      this.probando.set(false);
    }
  }

  async guardar(cambio: { activa?: boolean; compania?: string | null; automatico?: boolean }): Promise<void> {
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
      if (cambio.compania !== undefined) await this.cargarPersonas();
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

  async vincular(f: FilaPersona, erpEmpleado: string | null): Promise<void> {
    try {
      await this.api.put(`/integraciones/erpnext/personas/${f.empleadoId}`, { erpEmpleado });
      this.eligiendo.set(null);
      this.previa.set(null);
      await this.cargarPersonas();
    } catch (e) {
      this.error(e, 'No se pudo vincular');
    }
  }

  async quitar(f: FilaPersona): Promise<void> {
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
    const contactos = r.contactosAlErp
      ? this.estado()?.activa
        ? ` El contacto de ${r.contactosAlErp} ${r.contactosAlErp === 1 ? 'ficha se guarda' : 'fichas se guarda'} en el ERP.`
        : ` El contacto de ${r.contactosAlErp} ${r.contactosAlErp === 1 ? 'ficha' : 'fichas'} no va al ERP: la integración está apagada.`
      : '';
    this.confirmar.confirm({
      header: 'Sincronizar las fichas',
      message: `Se actualizan las fichas con ${r.datos} datos del ERP.${bajas}${contactos} Los cargos no: van persona por persona. Queda en auditoría.`,
      acceptLabel: 'Aplicar',
      rejectLabel: 'Volver',
      accept: () => void this.aplicar(),
    });
  }

  async aplicar(empleadoId?: number): Promise<void> {
    this.aplicando.set(true);
    try {
      const r = await this.api.post<{ fichasCambiadas: number; bajas: number; contactosAlErp: number }>(
        '/integraciones/erpnext/datos/aplicar',
        empleadoId ? { empleadoIds: [empleadoId] } : {},
      );
      const detalle = [
        r.bajas ? `${r.bajas} dadas de baja` : null,
        r.contactosAlErp ? `${r.contactosAlErp} ${r.contactosAlErp === 1 ? 'contacto va' : 'contactos van'} al ERP` : null,
      ].filter(Boolean);
      this.toast.add({
        severity: 'success',
        summary: `${r.fichasCambiadas} ${r.fichasCambiadas === 1 ? 'ficha actualizada' : 'fichas actualizadas'}`,
        detail: detalle.length ? detalle.join(' · ') : undefined,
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

  aplicarCargo(f: PreviaErp['fichas'][number], c: CambioFicha): void {
    this.confirmar.confirm({
      header: 'Cambiar el cargo',
      message: `${f.nombre} pasa de "${c.actual ?? 'sin cargo'}" a "${c.delErp}". El cargo arma el organigrama: puede cambiar su área, a quién reporta y quién aprueba sus permisos.`,
      acceptLabel: 'Cambiar cargo',
      rejectLabel: 'Volver',
      accept: async () => {
        try {
          await this.api.post(`/integraciones/erpnext/datos/cargo/${f.empleadoId}`, {});
          this.toast.add({ severity: 'success', summary: 'Cargo actualizado', detail: f.nombre });
          await this.verPrevia();
        } catch (e) {
          this.error(e, 'No se pudo cambiar el cargo');
        }
      },
    });
  }

  tieneDatos(f: PreviaErp['fichas'][number]): boolean {
    return f.cambios.some((c) => c.regla !== 'cargo') || f.alErp.length > 0;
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

  /** Los campos del ERP en palabras: "teléfono, dirección". */
  campos(lista: string[] | null): string {
    return (lista ?? []).map((c) => CAMPOS_ERP[c] ?? c).join(', ');
  }

  private error(e: unknown, titulo: string): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}
