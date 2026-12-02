import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { UsoService } from './uso.service';

const API = '/api/v1';

// ---- Tipos de la API (F1; migraran a libs/shared cuando se estabilicen) ----

export interface SucursalDto {
  id: number;
  codigo: string;
  nombre: string;
  color: string | null;
  timezone?: string | null;
  horarioSemanalId?: number | null;
  /** Quien imprime la asistencia de la sucursal para firmar (ADR-133); null = cada jefe directo. */
  firmaUsuarioId?: number | null;
  firmaUsuario?: { id: number; nombreCompleto: string | null; email: string; empleado: { nombre: string } | null } | null;
  _count?: { empleados: number; dispositivos: number };
}

/** Una hoja de asistencia para firmar (ADR-133): quien la imprime y a quienes hace firmar. */
export interface HojaFirmaDto {
  clave: string;
  tipo: 'sucursal' | 'jefe' | 'sin_jefe';
  titulo: string;
  responsable: { usuarioId: number; nombre: string } | null;
  firmaComo: string;
  personas: Array<{ empleadoId: number; nombre: string; cargo: string | null }>;
}

export interface AreaDto {
  id: number;
  nombre: string;
  color: string | null;
  _count?: { empleados: number };
}

export interface EmpleadoDto {
  id: number;
  pin: string;
  nombre: string;
  activo: boolean;
  observaciones: string | null;
  areaId: number | null;
  sucursalId?: number;
  sucursal: { codigo: string; nombre: string; color: string | null };
  area: { id: number; nombre: string; color: string | null } | null;
  dispositivoHabitual: { id: number; sn: string; alias: string | null } | null;
  /** Cargo de la ficha (lo manda /empleados para ordenar a la gente por cargo). */
  cargo?: string | null;
  /** Foto de perfil de la ficha (con ?v=); null si no tiene. */
  fotoUrl?: string | null;
  /** Correo corporativo de la ficha; el directorio de Empleados lo muestra en la tarjeta. */
  emailCorporativo?: string | null;
}

export interface DispositivoDto {
  id: number;
  sn: string;
  alias: string | null;
  autorizado: boolean;
  estado: 'nunca_visto' | 'online' | 'offline';
  ultimaVez: string | null;
  clockOffsetS: number | null;
  sucursal: { id: number; codigo: string; nombre: string };
  horarioSemanal: { id: number; nombre: string } | null;
  _count: { marcaciones: number; comandos: number };
}

export interface ComandoDto {
  id: number;
  cmd: string;
  estado: string;
  creado: string;
  entregadoEn: string | null;
  ackEn: string | null;
  ackReturn: string | null;
}

export interface MarcacionRecienteDto {
  id: number;
  pinRaw: string;
  punchLocal: string;
  origen: string;
  empleado: { nombre: string; pin: string } | null;
  dispositivo: { sn: string; alias: string | null; sucursal: { codigo: string } } | null;
  /** Hecha desde la app del celular (ADR-066): para abrir la foto y la ubicación. */
  movil?: {
    id: number;
    estado: 'por_revisar' | 'aceptada' | 'rechazada';
    alertas: string[];
    fotoBorrada: string | null;
  } | null;
}

export interface DiaReporteDto {
  fecha: string;
  turnoNombre: string | null;
  laborable: boolean;
  feriadoNombre: string | null;
  permiso: boolean;
  permisoTipo: string | null;
  permisoId: number | null;
  /** La otra mitad del día (2026-11-20): `permisoTipo` es el de la mañana y esto, el de la tarde. */
  permisoOtro?: { tipo: string; id: number } | null;
  /**
   * Medio día o permiso por horas (ADR-096): el día sigue laborable (`permiso` en false) y esto
   * es lo que cubre. `cubreLaEntrada`: empieza con la jornada.
   */
  permisoParcial?: { desde: string; hasta: string; mitad: 'manana' | 'tarde' | null; horas: number; cubreLaEntrada: boolean } | null;
  nMarcas: number;
  asignaciones: Array<{ rol: string; esperado: string; marca: string | null }>;
  huerfanas: string[];
  /** Las marcas del dia hechas desde el celular, por su hora HH:MM:SS (ADR-066). */
  delCelular?: Array<{ hora: string; id: number; estado: 'por_revisar' | 'aceptada' | 'rechazada' }>;
  /** Todas las marcas del día en orden, con lo que es cada una; `rol` null: marca extra (ADR-132). */
  marcasDelDia?: Array<{
    marcacionId: number;
    hora: string;
    diaOffset: number;
    origen: 'biometrico' | 'manual' | 'movil' | 'erp';
    rol: string | null;
    elegida: boolean;
  }>;
  /** De dónde sale cada lugar del horario y las horas extra del día (ADR-136). */
  origenes?: Record<string, { origen: string; hora?: string | null; horas?: number; motivo: string | null; por: string | null; en: string | null; erpId?: string } | null>;
  marcasExtra?: Array<{ marcacionId: number; hora: string; origen: string }>;
  /** La salida que eligió RR.HH. (ADR-132). */
  salidaElegida?: { marcacionId: number; hora: string; porId: number; por: string | null; en: string } | null;
  /** Lo trabajado después de la salida del horario, por tramos (ADR-132, desde el 28/11). */
  tramosExtra?: Array<{ desde: string; hasta: string; horas: number }>;
  horasTramosExtra?: number;
  tramoAbierto?: boolean;
  retrasoMin: number;
  saleTempranoMin: number;
  saleTempranoAlmuerzoMin: number;
  regresoTardeAlmuerzoMin: number;
  horasTrabajadas: number;
  /** La jornada del horario de ese dia (0 si no es laborable). */
  horasEsperadas: number;
  horasFaltantes: number;
  extrasHoras: number;
  /** Solo lo trabajado despues de la salida del horario (ADR-080). */
  extrasSalidaHoras?: number;
  revisar: boolean;
  /**
   * Un asueto aprobado en el Calendario del ERP (ADR-123): de dia completo el dia no es
   * laborable; por horas se trabaja lo que queda del horario. Si es feriado, no viene.
   */
  asueto?: AsuetoDelDiaDto | null;
  /** La tolerancia de ese dia que puso RR.HH. (ADR-134): `minutos` null = todo el dia sin atrasos. */
  tolerancia?: { id: number | string; origen?: 'app' | 'erp'; motivo: string; minutos: number | null } | null;
  /** El horario especial de RR.HH. que rigió ese día (ADR-138): una feria. */
  horarioEspecial?: { id: number | string; origen?: 'app' | 'erp'; motivo: string } | null;
}

export interface AsuetoDelDiaDto {
  id: string;
  nombre: string;
  detalle: string | null;
  diaCompleto: boolean;
  horaDesde: string | null;
  horaHasta: string | null;
}

/** "Hoy tienes asueto: Aniversario." / "… de 13:00 a 18:30 …" (ADR-123). */
export function textoAsueto(a: AsuetoDelDiaDto, cuando = 'Hoy'): string {
  const horas = !a.diaCompleto && a.horaDesde && a.horaHasta ? ` de ${a.horaDesde} a ${a.horaHasta}` : '';
  const motivo = a.detalle ?? a.nombre;
  return `${cuando} tienes asueto${horas}${motivo ? `: ${motivo.replace(/\.$/, '')}` : ''}.`;
}

export interface ResumenDto {
  diasLaborables: number;
  diasConMarca: number;
  faltas: number;
  permisosDias: number;
  /** Horas de permisos por horas (ADR-096). */
  permisosHoras?: number;
  horasTrabajadas: number;
  retrasoCantidad: number;
  retrasoMinutos: number;
  salidaTempranoCantidad: number;
  salidaTempranoMinutos: number;
  horasFaltantes: number;
  extrasLaborables: number;
  extrasFestivos: number;
  diasRevisar: number;
}

export interface EmpleadoReporteDto {
  empleadoId: number;
  pin: string;
  nombre: string;
  sucursal: string;
  sucursalColor: string | null;
  area: string | null;
  areaColor: string | null;
  fotoUrl: string | null;
  /** El cargo de la ficha (ADR-087). */
  cargo?: string | null;
  observaciones: string | null;
  dias: DiaReporteDto[];
  resumen: ResumenDto;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly uso = inject(UsoService);

  get<T>(ruta: string, params?: Record<string, string | number | undefined>): Promise<T> {
    const limpio = Object.fromEntries(
      Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== ''),
    ) as Record<string, string | number>;
    return this.vigilado('GET', ruta, firstValueFrom(this.http.get<T>(`${API}${ruta}`, { params: limpio })));
  }

  post<T>(ruta: string, body: unknown): Promise<T> {
    return this.vigilado('POST', ruta, firstValueFrom(this.http.post<T>(`${API}${ruta}`, body)));
  }

  patch<T>(ruta: string, body: unknown): Promise<T> {
    return this.vigilado('PATCH', ruta, firstValueFrom(this.http.patch<T>(`${API}${ruta}`, body)));
  }

  put<T>(ruta: string, body: unknown): Promise<T> {
    return this.vigilado('PUT', ruta, firstValueFrom(this.http.put<T>(`${API}${ruta}`, body)));
  }

  del<T>(ruta: string): Promise<T> {
    return this.vigilado('DELETE', ruta, firstValueFrom(this.http.delete<T>(`${API}${ruta}`)));
  }

  /** Si el pedido falla por el servidor o la red, queda en la medicion de uso (ADR-072). */
  private vigilado<T>(metodo: string, ruta: string, pedido: Promise<T>): Promise<T> {
    return pedido.catch((e: unknown) => {
      this.uso.fallo(metodo, ruta, e instanceof HttpErrorResponse ? e.status : 0);
      throw e;
    });
  }
}
