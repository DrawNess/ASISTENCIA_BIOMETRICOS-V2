import type { Rol } from './roles';

/**
 * Catalogo de permisos de la app (ADR-029). Cada permiso es una capacidad
 * concreta que la API exige y la pantalla usa para mostrar u ocultar. El
 * rol trae un juego por defecto (lo que hoy hace cada rol); el admin puede
 * ajustarlo por rol y, por excepcion, por usuario. Lo que decide el
 * organigrama (aprobar a la gente a cargo) no se toca desde aca.
 */
export const PERMISOS = [
  // ---- Personal: lo que cada uno pide para si ----
  {
    clave: 'adelantos.pedir',
    grupo: 'Personal',
    label: 'Pedir adelantos de sueldo',
    descripcion:
      'Pedir un adelanto, hasta el tope de lo que se puede deber (ADR-059). De fabrica lo tienen todos; se puede apagar por rol o por persona.',
  },
  {
    clave: 'prestamos.pedir',
    grupo: 'Personal',
    label: 'Pedir préstamos en cuotas',
    descripcion:
      'Pedir un préstamo que se descuenta en cuotas mensuales, con el mismo tope que los adelantos (ADR-062). De fabrica lo tienen todos; se puede apagar por rol o por persona.',
  },
  {
    clave: 'horas_extra.pedir',
    grupo: 'Personal',
    label: 'Pedir el pago de horas extra',
    descripcion:
      'Pedir, por día y con las marcas del reloj o del celular, que se paguen las horas trabajadas de más (ADR-070). Las aprueba RR.HH. De fabrica lo tienen todos; se puede apagar por rol o por persona.',
  },
  {
    clave: 'permisos.pasados',
    grupo: 'Personal',
    label: 'Pedir permisos de días pasados',
    descripcion:
      'Pedir un permiso o una vacación de un día que ya pasó, hasta los días hábiles atrás que se eligen aquí abajo. Los días que vienen se piden siempre, con las reglas de siempre. De fábrica no lo tiene nadie: RR.HH. lo registra por la persona.',
  },
  {
    clave: 'marcas.fuera',
    grupo: 'Personal',
    label: 'Marcar fuera de la oficina',
    descripcion:
      'Marcar entrada y salida desde la app del celular, con foto y ubicacion, para quien trabaja en la calle (ADR-066). De fabrica no lo tiene nadie: se da por persona.',
  },
  {
    clave: 'vacaciones.ver',
    grupo: 'Personal',
    label: 'Ver mis vacaciones',
    descripcion:
      'La tarjeta de vacaciones en el Inicio, Mi perfil y Solicitudes, en la app y la web: lo gozado, lo que está en trámite y, con los permisos de abajo, el saldo (ADR-110). Apagado no ve nada de sus vacaciones, ni el saldo, pero las sigue pidiendo. De fábrica lo tienen todos; se quita por rol o por persona.',
  },
  {
    clave: 'vacaciones.activos',
    grupo: 'Personal',
    label: 'Ver mi saldo de vacaciones sin las duodécimas',
    descripcion:
      'Su saldo con la cuenta del ERP: días activos (los de los años ya cumplidos), Total días, lo prestado o anticipado y cuándo se activan los siguientes, sin las duodécimas (ADR-106). De fábrica lo tienen todos; se quita por rol o por persona.',
  },
  {
    clave: 'vacaciones.saldo',
    grupo: 'Personal',
    label: 'Ver mi saldo de vacaciones con las duodécimas',
    descripcion:
      'Además del saldo sin duodécimas, las duodécimas del año en curso y el libro gestión por gestión. De fabrica solo RR.HH. y el admin, hasta que los saldos estén regularizados (ADR-076); se da por rol o por persona.',
  },
  {
    clave: 'asistencia.historial',
    grupo: 'Personal',
    label: 'Ver mi asistencia de meses anteriores',
    descripcion:
      'Mi asistencia de los meses pasados, en la web y en la app. De fabrica solo RR.HH. y el admin: los demás ven el mes en curso (ADR-076); se da por rol o por persona.',
  },

  // ---- Equipo: lo que hace quien tiene gente a cargo ----
  {
    clave: 'permisos.aprobar',
    grupo: 'Equipo',
    label: 'Aprobar los permisos de mi gente',
    descripcion: 'La etapa 1 de las solicitudes de quienes reportan a mi cargo. Lo decide el organigrama.',
    fijo: 'organigrama',
  },
  {
    clave: 'reportes.equipo',
    grupo: 'Equipo',
    label: 'Reportes y timesheet de mi gente',
    descripcion:
      'La asistencia de quienes cuelgan de mi cargo en el organigrama (mi area y las de abajo): Reportes y el Timesheet mensual, solo de ellos. De fabrica, el jefe de area (ADR-086).',
  },
  {
    clave: 'reportes.ver',
    grupo: 'Toda la empresa',
    label: 'Reportes, dashboard y timesheet de toda la empresa',
    descripcion:
      'Asistencia de toda la gente: dashboard, tablero por area, ficha diaria, marcaciones recientes. De fabrica, RR.HH. y el admin; el jefe de area solo ve a su gente (ADR-086).',
  },
  {
    clave: 'tareas.equipo',
    grupo: 'Equipo',
    label: 'Tareas de mi equipo',
    descripcion: 'Asignar tareas a quienes reportan a mi cargo y ver las suyas.',
  },
  {
    clave: 'anuncios.equipo',
    grupo: 'Equipo',
    label: 'Anuncios para mi equipo',
    descripcion: 'Publicar en las areas donde tengo gente a cargo.',
  },
  {
    clave: 'agenda.equipo',
    grupo: 'Equipo',
    label: 'Agenda de mi equipo',
    descripcion: 'Ver con detalle la agenda, las ausencias y los cumpleanos de mi gente.',
  },
  {
    clave: 'eventos.grupos',
    grupo: 'Equipo',
    label: 'Invitar a mi equipo',
    descripcion: 'Invitar de una vez a mi equipo, a mis areas o a mis cargos a un evento.',
  },

  // ---- Toda la empresa: lo de RRHH ----
  {
    clave: 'permisos.gestionar',
    grupo: 'Toda la empresa',
    label: 'Gestionar permisos de todos',
    descripcion: 'Aprobacion final, alta directa, corregir solicitudes y ver el historial completo.',
  },
  {
    clave: 'vacaciones.gestionar',
    grupo: 'Toda la empresa',
    label: 'Vacaciones de todos',
    descripcion: 'Saldos, dias tomados, ajustes e importacion de la plantilla.',
  },
  {
    clave: 'horarios.especiales',
    grupo: 'Toda la empresa',
    label: 'Horarios especiales',
    descripcion: 'Poner a unas personas otro horario por unas fechas (una feria): el atraso se mide contra ese horario y lo de después de su salida son horas extra.',
  },
  {
    clave: 'tolerancias.dia',
    grupo: 'Toda la empresa',
    label: 'Tolerancia de un dia',
    descripcion: 'Poner tolerancia un dia o unos dias (un paro, una marcha): los atrasos no cuentan hasta esos minutos.',
  },
  {
    clave: 'fichas.gestionar',
    grupo: 'Toda la empresa',
    label: 'Fichas de todos',
    descripcion: 'Ver y editar la ficha de cualquiera: cargo, fecha de ingreso, contrato, salario.',
  },
  {
    clave: 'empleados.gestionar',
    grupo: 'Toda la empresa',
    label: 'Empleados y organigrama',
    descripcion: 'Registros del biometrico, areas, cargos y quien ocupa cada cargo.',
  },
  {
    clave: 'empleados.unir',
    grupo: 'Toda la empresa',
    label: 'Unir registros de una persona',
    descripcion:
      'Cuando un traslado dejó dos registros de la misma persona: pasar sus marcas, permisos y lo demás al registro que queda, y volver a separarlos (ADR-139).',
  },
  {
    clave: 'marcas.editar',
    grupo: 'Toda la empresa',
    label: 'Editar marcaciones',
    descripcion: 'Agregar o borrar marcas a mano en la ficha diaria. Queda auditado.',
  },
  {
    clave: 'tareas.todas',
    grupo: 'Toda la empresa',
    label: 'Tareas de toda la empresa',
    descripcion: 'Ver y asignar tareas a cualquiera, y cerrar o cancelar las de otros.',
  },
  {
    clave: 'anuncios.empresa',
    grupo: 'Toda la empresa',
    label: 'Anuncios para toda la empresa',
    descripcion: 'Publicar para todos o para cualquier area, y editar o borrar anuncios ajenos.',
  },
  {
    // Aparte de anuncios.empresa: en produccion los trabajadores publican para
    // todos, y quien carga el amigo invisible ve todas las parejas (ADR-142).
    // Queda en la app aunque el ERP defina los permisos.
    clave: 'anuncios.amigo_invisible',
    grupo: 'Toda la empresa',
    label: 'Amigo invisible',
    descripcion: 'Cargar las parejas del amigo invisible y ver la lista completa de quien le regala a quien. De fabrica, RR.HH. y el admin.',
    fijo: 'admin',
  },
  {
    clave: 'agenda.todos',
    grupo: 'Toda la empresa',
    label: 'Agenda de todos',
    descripcion: 'Ver con detalle la agenda de cualquiera, las ausencias y los cumpleanos de toda la empresa.',
  },
  {
    clave: 'eventos.ajenos',
    grupo: 'Toda la empresa',
    label: 'Eventos de otros',
    descripcion: 'Abrir, editar o cancelar eventos ajenos, e invitar a toda la empresa o a cualquier area.',
  },
  {
    clave: 'kardex.ver',
    grupo: 'Toda la empresa',
    label: 'Kardex del personal',
    descripcion:
      'Ver el kardex de cualquiera para tomar decisiones: datos, asistencia, vacaciones, permisos, sueldo, documentos e historial.',
  },
  {
    clave: 'adelantos.ver',
    grupo: 'Toda la empresa',
    label: 'Adelantos de sueldo de todos',
    descripcion: 'Ver las solicitudes de adelanto de cualquiera, lo que debe cada uno y si esta dentro del limite.',
  },
  {
    clave: 'adelantos.aprobar',
    grupo: 'Toda la empresa',
    label: 'Aprobar adelantos de sueldo',
    descripcion: 'Aprobar o rechazar las solicitudes de adelanto. De fabrica, solo RR.HH.',
  },
  {
    clave: 'descuentos.gestionar',
    grupo: 'Toda la empresa',
    label: 'Descuentos del mes',
    descripcion:
      'Las sanciones del articulo 45 (atrasos e inasistencias) y los adelantos por descontar: revisarlos, ajustarlos y mandarlos a la planilla del ERP.',
  },
  {
    clave: 'horas_extra.reglas',
    grupo: 'Toda la empresa',
    label: 'Reglas de horas extra',
    descripcion:
      'Configuración → Horas extra: el valor hora (sueldo ÷ 30 ÷ 8), los recargos, el tope por día, el mínimo, el redondeo y el plazo para pedir (ADR-070). De fabrica, RR.HH. y el admin.',
  },
  {
    clave: 'marcas.fuera.revisar',
    grupo: 'Toda la empresa',
    label: 'Revisar las marcas de afuera de todos',
    descripcion:
      'Aceptar o rechazar las marcas hechas desde el celular de cualquier persona y aprobar los cambios de celular (ADR-066). El jefe revisa las de su gente sin este permiso.',
  },
  {
    clave: 'documentos.gestionar',
    grupo: 'Toda la empresa',
    label: 'Documentos de la empresa',
    descripcion: 'Subir y ordenar manuales, politicas y formularios, y decidir quien los ve.',
  },

  // ---- Sistema: lo del admin ----
  {
    clave: 'usuarios.gestionar',
    grupo: 'Sistema',
    label: 'Usuarios y cuentas',
    descripcion: 'Crear cuentas, cambiar roles y contrasenas.',
    fijo: 'admin',
  },
  {
    clave: 'configuracion.gestionar',
    grupo: 'Sistema',
    label: 'Configuracion',
    descripcion: 'Empresa, sucursales, turnos y horarios, feriados, tolerancias, organigrama.',
    fijo: 'admin',
  },
  {
    clave: 'permisos.configurar',
    grupo: 'Sistema',
    label: 'Configurar estos permisos',
    descripcion: 'La pantalla de permisos por rol y por usuario.',
    fijo: 'admin',
  },
  {
    clave: 'vacaciones.reglas',
    grupo: 'Sistema',
    label: 'Reglas de vacaciones',
    descripcion: 'Dias habiles, adelantos, alertas de acumulacion.',
  },
  {
    clave: 'equipos.gestionar',
    grupo: 'Sistema',
    label: 'Equipos biometricos',
    descripcion: 'Ver, configurar y mandar comandos a los relojes.',
  },
  {
    clave: 'auditoria.ver',
    grupo: 'Sistema',
    label: 'Auditoria',
    descripcion: 'Quien hizo que y cuando.',
  },
  {
    clave: 'sueldos.ver',
    grupo: 'Sistema',
    label: 'Sueldos y aportes',
    descripcion: 'Ver el sueldo y los aportes de cualquiera, leidos del ERP al momento. Solo el admin: no se puede dar a nadie mas.',
    fijo: 'solo_admin',
  },
  {
    clave: 'integraciones.gestionar',
    grupo: 'Sistema',
    label: 'Integraciones',
    descripcion: 'Conectar con el ERP, emparejar personas y traer sus datos.',
  },
  {
    clave: 'finanzas.reglas',
    grupo: 'Sistema',
    label: 'Reglas de anticipos y prestamos',
    descripcion:
      'La pantalla de reglas de RR.HH. para anticipos y prestamos (ADR-074): abierto o cerrado, dias del mes, antiguedad, cuotas, topes y bloqueos por persona. Nadie la tiene hasta que el admin la da.',
  },
  {
    clave: 'uso.ver',
    grupo: 'Sistema',
    label: 'Uso de la app y la web',
    descripcion:
      'Quien entra, desde donde, a que pantallas y que hace; y los errores que ve la app (ADR-072). Solo el admin: no se puede dar a nadie mas.',
    fijo: 'solo_admin',
  },
] as const satisfies ReadonlyArray<{
  clave: string;
  grupo: 'Personal' | 'Equipo' | 'Toda la empresa' | 'Sistema';
  label: string;
  descripcion: string;
  /** 'admin': el admin no lo puede perder (evita quedar afuera). 'organigrama': no se edita, lo decide la cadena de mando. */
  /**
   * admin: el admin no puede perderlo. organigrama: lo decide la cadena de
   * mando. solo_admin: lo tiene el admin y nadie mas, ni por ajustes (ADR-055).
   */
  fijo?: 'admin' | 'organigrama' | 'solo_admin';
}>;

export type PermisoClave = (typeof PERMISOS)[number]['clave'];
export type PermisoDef = (typeof PERMISOS)[number];

export function fijoDe(p: PermisoDef): 'admin' | 'organigrama' | 'solo_admin' | undefined {
  return 'fijo' in p ? p.fijo : undefined;
}
export type GrupoPermiso = (typeof PERMISOS)[number]['grupo'];

export const CLAVES_PERMISO: readonly PermisoClave[] = PERMISOS.map((p) => p.clave);

export function esPermisoClave(x: unknown): x is PermisoClave {
  return typeof x === 'string' && (CLAVES_PERMISO as readonly string[]).includes(x);
}

const EQUIPO: PermisoClave[] = [
  'permisos.aprobar',
  'reportes.equipo',
  'tareas.equipo',
  'anuncios.equipo',
  'agenda.equipo',
  'eventos.grupos',
];
const EMPRESA: PermisoClave[] = [
  // Toda la empresa en Reportes, Dashboard y Timesheet; el jefe de area tiene reportes.equipo (ADR-086)
  'reportes.ver',
  'permisos.gestionar',
  'vacaciones.gestionar',
  'tolerancias.dia',
  'horarios.especiales',
  'fichas.gestionar',
  'empleados.gestionar',
  'empleados.unir',
  'tareas.todas',
  'anuncios.empresa',
  'anuncios.amigo_invisible',
  'agenda.todos',
  'eventos.ajenos',
  'documentos.gestionar',
  'kardex.ver',
  'adelantos.ver',
  'descuentos.gestionar',
  'marcas.fuera.revisar',
  'horas_extra.reglas',
];
const SISTEMA: PermisoClave[] = [
  'usuarios.gestionar',
  'configuracion.gestionar',
  'permisos.configurar',
  'vacaciones.reglas',
  'equipos.gestionar',
  'auditoria.ver',
  'marcas.editar',
  'integraciones.gestionar',
  'sueldos.ver',
  'uso.ver',
];

/** Lo de cada persona para si: todos pueden pedir adelantos de sueldo (ADR-059) y prestamos (ADR-062). */
const PERSONAL: PermisoClave[] = ['adelantos.pedir', 'prestamos.pedir', 'horas_extra.pedir', 'vacaciones.ver', 'vacaciones.activos'];
/** Lo que una persona ve de si misma solo cuando RR.HH. lo abre (ADR-076): de fabrica, RR.HH. y el admin. */
const DE_SI_MISMO_CERRADO: PermisoClave[] = ['vacaciones.saldo', 'asistencia.historial'];

/** Lo que cada rol tiene de fabrica: exactamente lo que hacia antes de existir esta pantalla. */
export const PERMISOS_POR_ROL: Record<Rol, readonly PermisoClave[]> = {
  trabajador: PERSONAL,
  jefe_area: [...PERSONAL, ...EQUIPO],
  // RRHH edita marcas solo si su usuario tiene la casilla (se suma aparte).
  // Los adelantos los aprueba RRHH; el admin los ve (ADR-059).
  rrhh: [...PERSONAL, ...EQUIPO, ...EMPRESA, 'adelantos.aprobar', ...DE_SI_MISMO_CERRADO],
  admin: [...PERSONAL, ...EQUIPO, ...EMPRESA, ...SISTEMA, ...DE_SI_MISMO_CERRADO],
};

/** Lo que el admin no puede perder, para no quedar afuera de la configuracion. */
export const FIJOS_ADMIN: readonly PermisoClave[] = PERMISOS.filter((p) => fijoDe(p) === 'admin' || fijoDe(p) === 'solo_admin').map(
  (p) => p.clave,
);

/** Lo que tiene solo el admin: no se le da a nadie mas, ni por rol ni por usuario (ADR-055). */
export const SOLO_ADMIN: readonly PermisoClave[] = PERMISOS.filter((p) => fijoDe(p) === 'solo_admin').map((p) => p.clave);

/**
 * Lo que el ERP puede definir cuando la empresa prende los ajustes de la
 * integracion (ADR-119): Personal, Equipo y Toda la empresa. Queda siempre en
 * la app el grupo Sistema (usuarios, configuracion, integraciones, auditoria,
 * sueldos) y todo lo que tiene candado: lo fijo del admin, lo que es solo del
 * admin y lo que decide el organigrama.
 */
export function gobernableDesdeErp(p: PermisoDef): boolean {
  return p.grupo !== 'Sistema' && fijoDe(p) === undefined;
}

export const PERMISOS_DEL_ERP: readonly PermisoClave[] = PERMISOS.filter(gobernableDesdeErp).map((p) => p.clave);

/**
 * Los permisos que cambian lo que llega a la planilla del ERP: quien los tiene
 * aprueba permisos sin goce y horas extra, anticipos y prestamos, corrige
 * marcas o arma los descuentos del mes. La pantalla del ERP los marca para que
 * RR.HH. lo vea antes de darlos de mas.
 */
export const PERMISOS_DE_PLANILLA: readonly PermisoClave[] = [
  'permisos.gestionar',
  'vacaciones.gestionar',
  'tolerancias.dia',
  'horarios.especiales',
  'marcas.editar',
  'marcas.fuera.revisar',
  'adelantos.aprobar',
  'descuentos.gestionar',
];

/** Ajustes guardados por empresa: solo lo que difiere de fabrica. */
export interface AjustesPermisos {
  roles: Partial<Record<Rol, Partial<Record<PermisoClave, boolean>>>>;
  usuarios: Record<string, Partial<Record<PermisoClave, boolean>>>;
}

/**
 * Los permisos efectivos de un usuario: fabrica del rol, mas los ajustes del
 * rol, mas la casilla vieja de "editar marcas", mas las excepciones del
 * usuario. El admin conserva siempre los fijos; lo del organigrama no se
 * toca.
 */
export function permisosEfectivos(
  u: { id: number; rol: Rol; canEditMarks?: boolean },
  ajustes: AjustesPermisos | null | undefined,
): PermisoClave[] {
  const set = new Set<PermisoClave>(PERMISOS_POR_ROL[u.rol]);
  const fijosOrganigrama = new Set(PERMISOS.filter((p) => fijoDe(p) === 'organigrama').map((p) => p.clave));
  const aplicar = (cambios: Partial<Record<PermisoClave, boolean>> | undefined) => {
    for (const [clave, valor] of Object.entries(cambios ?? {})) {
      if (!esPermisoClave(clave) || fijosOrganigrama.has(clave)) continue;
      if (valor) set.add(clave);
      else set.delete(clave);
    }
  };
  aplicar(ajustes?.roles?.[u.rol]);
  if (u.rol === 'rrhh' && u.canEditMarks) set.add('marcas.editar');
  aplicar(ajustes?.usuarios?.[String(u.id)]);
  if (u.rol === 'admin') for (const c of FIJOS_ADMIN) set.add(c);
  else for (const c of SOLO_ADMIN) set.delete(c);
  return CLAVES_PERMISO.filter((c) => set.has(c));
}

/** Para los servicios y las pantallas: "puede hacer esto?". */
export function tiene(u: { permisos?: readonly string[] } | null | undefined, clave: PermisoClave): boolean {
  return u?.permisos?.includes(clave) ?? false;
}
