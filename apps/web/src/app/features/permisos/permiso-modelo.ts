/** Tipos y etiquetas compartidos por las vistas de permisos. */

export interface PersonaDto {
  /** Id de usuario: viene en la cadena (jefes), no en todas las respuestas. */
  id?: number;
  nombreCompleto: string | null;
  email: string;
  rol?: string;
  esSuplente?: boolean;
  /** Foto de perfil plana: viene en la cadena (jefes). */
  fotoUrl?: string | null;
  /** Foto de perfil de su empleado: viene en solicitadoPor, aprobadores y mensajes. */
  empleado?: { ficha?: { fotoUrl?: string | null } | null } | null;
}

export type EstadoPermiso = 'solicitado' | 'aprobado_jefe' | 'aprobado' | 'rechazado' | 'cancelado';

/** Donde se corto la solicitud: el visto bueno de la sede (ADR-097), el jefe o RR.HH. */
export type EtapaRechazo = 'visto_bueno' | 'jefe' | 'rrhh';

export interface PermisoDto {
  id: number;
  tipo: string;
  /** Vacacion pedida con menos anticipacion que la regla, como excepcion (2026-11-18). */
  excepcionAnticipacion?: boolean;
  fechaDesde: string;
  fechaHasta: string;
  medioDia: boolean;
  /** Medio dia: la manana o la tarde (ADR-096); null en los de antes. */
  mitad?: string | null;
  /** Permiso por horas (ADR-096): 'HH:MM', en un solo dia. */
  horaDesde?: string | null;
  horaHasta?: string | null;
  /** Los minutos de su horario que cubre un permiso por horas. */
  minutos?: number | null;
  /** Vacaciones: los dias habiles que descuenta (ADR-060). null en los demas tipos. */
  diasHabiles?: number | null;
  motivo: string;
  /** De que se trata, segun quien pide (ADR-063): salud, tramite, familiar o personal. */
  pista?: string | null;
  /** Lo que pidio la persona ('permiso' o 'vacacion') antes de que RRHH lo calificara. */
  tipoPedido?: string | null;
  /** Quienes aprueban la etapa 1 (vacio = sin etapa 1). */
  aprobadorUsuarioIds?: number[];
  /** Quienes dan el visto bueno antes del jefe (ADR-097); vacio = sin visto bueno. */
  vistoBuenoUsuarioIds?: number[];
  /** El cargo que da el visto bueno: "Encargado Operativo de Sucursal". */
  vistoBuenoVia?: string | null;
  vistoBuenoEn?: string | null;
  vistoBuenoPor?: PersonaDto | null;
  /** Lo calcula la API: si espera el visto bueno, si ya lo tiene o si no lleva. */
  vistoBueno?: 'pendiente' | 'dado' | 'negado' | null;
  estado: EstadoPermiso;
  etapaRechazo: EtapaRechazo | null;
  rechazoMotivo: string | null;
  creado: string;
  aprobadoJefeEn: string | null;
  aprobadoRrhhEn: string | null;
  empleado: {
    id: number;
    nombre: string;
    pin: string;
    areaId: number | null;
    sucursal: { codigo: string; nombre?: string };
    /** Foto de perfil (con ?v=); null si no tiene. */
    ficha?: { fotoUrl?: string | null } | null;
  };
  solicitadoPor: PersonaDto;
  aprobadoJefePor: PersonaDto | null;
  aprobadoRrhhPor: PersonaDto | null;
  /** RR.HH. confirmó lo que aprobó el jefe (ADR-100); null = sin confirmar. */
  confirmadoEn?: string | null;
  confirmadoPor?: PersonaDto | null;
  /** La hoja firmada que envió el solicitante (sin los bytes: /permisos/:id/hoja-firmada). */
  hojaFirmada?: HojaFirmadaDto | null;
}

export interface HojaFirmadaDto {
  subido: string;
  mime: string;
  nombreArchivo: string;
  tamano: number;
  subidoPor: PersonaDto;
}

export interface MensajeDto {
  id: number;
  cuerpo: string;
  creado: string;
  usuario: PersonaDto;
}

export interface CadenaDto {
  empleado: { id: number; nombre: string; fotoUrl?: string | null } | null;
  area: { id: number; nombre: string; color: string | null } | null;
  jefes: PersonaDto[];
  /** Si aprueba el jefe de otra area (la de arriba), cual (ADR-023). */
  apruebaVia?: { id: number; nombre: string } | null;
  /** Como se llama la etapa 1: el cargo de arriba ("Encargado de Almacen") o "Jefe de <area>". */
  etapa?: string | null;
  rrhh: PersonaDto[];
  /** Quien da el visto bueno antes del jefe (ADR-097): el cargo y las personas. null = no lleva. */
  vistoBueno?: { etapa: string | null; personas: PersonaDto[] } | null;
}

/** Una correccion de RRHH, reconstruida desde auditoria. */
export interface CorreccionDto {
  id: number;
  cuando: string;
  por: PersonaDto | null;
  razon: string;
  cambios: { campo: string; antes: unknown; despues: unknown }[];
}

export interface PermisoDetalleDto extends PermisoDto {
  /** Quienes quedaron anotados para la etapa 1 al crearla (ADR-024); vacío = sin etapa 1. */
  aprobadorUsuarioIds?: number[];
  /** Membrete de la hoja impresa. */
  empresa: { nombre: string } | null;
  mensajes: MensajeDto[];
  correcciones: CorreccionDto[];
  /** Cancelada porque RR.HH. la eliminó (2026-12-09): quién, cuándo y por qué. */
  eliminacion?: { cuando: string; por: { nombreCompleto: string | null; email: string } | null; razon: string } | null;
  cadena: Omit<CadenaDto, 'empleado'>;
  /** Le toca resolver la etapa 1: es el aprobador anotado o esta mas arriba en la cadena. */
  puedoAprobarEtapa1?: boolean;
  /** Le toca dar el visto bueno (o es RR.HH. y puede destrabarlo). */
  puedoDarVistoBueno?: boolean;
  /** RR.HH. confirma lo que aprobó el jefe, y lo califica (ADR-100). */
  puedoConfirmar?: boolean;
  /** RR.HH. registra lo confirmado, con la hoja firmada (ADR-099). */
  puedoRegistrar?: boolean;
  /** El solicitante (o RR.HH.) envía la hoja firmada: desde que se confirma hasta el registro. */
  puedoEnviarHoja?: boolean;
  /** El cargo de quien resolvió la etapa del jefe si no era el anotado (alguien más arriba en la cadena). */
  aprobadoJefeCargo?: string | null;
}

export const CAMPO_LABEL: Record<string, string> = {
  tipo: 'Tipo de permiso',
  fechaDesde: 'Desde',
  fechaHasta: 'Hasta',
  medioDia: 'Medio día',
  mitad: 'Mitad del día',
  horaDesde: 'Sale a las',
  horaHasta: 'Vuelve a las',
  minutos: 'Tiempo del horario',
  motivo: 'Motivo',
};

export const TIPOS_PERMISO = [
  { label: 'Permiso con goce de haber', value: 'permiso_goce' },
  { label: 'Permiso sin goce de haber', value: 'permiso_sin_goce' },
  { label: 'Vacacion', value: 'vacacion' },
  { label: 'Permiso a cuenta de vacacion', value: 'a_cuenta_vacacion' },
  { label: 'Licencia medica', value: 'licencia_medica' },
  // Por un buen trabajo, solo la pone RRHH (ADR-107).
  { label: 'Compensación', value: 'compensacion' },
  // Lo pide la persona en la semana de su cumpleanos (ADR-128).
  { label: 'Medio día de cumpleaños', value: 'cumpleanos' },
  { label: 'Otro', value: 'otro' },
  // Lo pide la persona; RRHH lo califica al aprobar (ADR-063).
  { label: 'Permiso (por calificar)', value: 'permiso' },
];

export const TIPO_LABEL: Record<string, string> = Object.fromEntries(
  TIPOS_PERMISO.map((t) => [t.value, t.label]),
);

// El jefe aprueba (y desde ahi vale); RR.HH. confirma, se firma la hoja y
// RR.HH. la registra (ADR-099, ADR-100). Lo de en medio lo dice etiquetaEstado.
export const ESTADO_LABEL: Record<EstadoPermiso, string> = {
  solicitado: 'Esperando al jefe de área',
  aprobado_jefe: 'Aprobado · falta registrar',
  aprobado: 'Registrado',
  rechazado: 'Rechazado',
  cancelado: 'Cancelado',
};

/**
 * Dónde está lo aprobado en la parte de RR.HH. (ADR-100): falta que RR.HH. lo
 * confirme, falta la hoja firmada del solicitante, o ya llegó y falta
 * registrarlo. Sin jefe (y con el visto bueno si lo llevaba), una solicitud
 * recién enviada ya está por confirmar.
 */
export type FaseRrhh = 'por_confirmar' | 'falta_hoja' | 'por_registrar' | null;

export function faseRrhh(p: {
  estado: EstadoPermiso;
  confirmadoEn?: string | null;
  hojaFirmada?: HojaFirmadaDto | null;
  aprobadorUsuarioIds?: number[] | null;
  vistoBueno?: 'pendiente' | 'dado' | 'negado' | null;
}): FaseRrhh {
  if (p.estado === 'aprobado_jefe') return !p.confirmadoEn ? 'por_confirmar' : p.hojaFirmada ? 'por_registrar' : 'falta_hoja';
  if (p.estado === 'solicitado' && (p.aprobadorUsuarioIds?.length ?? 1) === 0 && p.vistoBueno !== 'pendiente') return 'por_confirmar';
  return null;
}

/** El estado en palabras, con la parte de RR.HH. (ADR-100). */
export function etiquetaEstado(p: Parameters<typeof faseRrhh>[0]): string {
  if (p.estado === 'aprobado_jefe') {
    const fase = faseRrhh(p);
    if (fase === 'falta_hoja') return 'Confirmado · falta la hoja firmada';
    if (fase === 'por_registrar') return 'Confirmado · falta registrar';
    return 'Aprobado · falta confirmar';
  }
  // En curso puede no estar en el jefe: espera el visto bueno, o no tiene jefe y ya es de RR.HH.
  if (p.estado === 'solicitado') {
    if (p.vistoBueno === 'pendiente') return 'Esperando el visto bueno';
    if (faseRrhh(p) === 'por_confirmar') return 'Esperando a RR.HH.';
  }
  return ESTADO_LABEL[p.estado];
}

export function severidadEstado(
  estado: EstadoPermiso,
): 'success' | 'danger' | 'warn' | 'secondary' {
  if (estado === 'aprobado') return 'success';
  if (estado === 'rechazado') return 'danger';
  if (estado === 'cancelado') return 'secondary';
  return 'warn';
}

/** Cuantos dias antes la pidio: de cuando la creo al primer dia. */
export function diasDeAnticipacion(p: { creado: string; fechaDesde: string }): number {
  const creado = Date.parse(`${p.creado.slice(0, 10)}T00:00:00Z`);
  return Math.max(0, Math.round((Date.parse(`${p.fechaDesde.slice(0, 10)}T00:00:00Z`) - creado) / 86_400_000));
}
