/**
 * El contacto de la persona, de la app hacia el ERP (ADR-048).
 *
 * El contacto (teléfono, correo personal, dirección, estado civil y contacto
 * de emergencia) se edita en la app y se guarda también en el ERP. Acá está
 * qué campo va a cuál, qué valores acepta el ERP y cuándo dos valores son el
 * mismo dato escrito distinto (para no reescribir el ERP por una mayúscula).
 */

/** El contacto como lo tiene la ficha de la app. */
export interface ContactoApp {
  telefono?: string | null;
  emailPersonal?: string | null;
  direccion?: string | null;
  estadoCivil?: string | null;
  /** El contacto de emergencia principal (el primero). */
  emergencia?: { nombre?: string | null; parentesco?: string | null; telefono?: string | null } | null;
}

/** Los campos del Employee de ERPNext que se escriben desde la app. */
export const CAMPOS_CONTACTO_ERP = [
  'cell_number',
  'personal_email',
  'current_address',
  'marital_status',
  'person_to_be_contacted',
  'relation',
  'emergency_phone_number',
] as const;
export type CampoContactoErp = (typeof CAMPOS_CONTACTO_ERP)[number];

export type ContactoErp = Partial<Record<CampoContactoErp, string>>;

export const ETIQUETAS_CONTACTO_ERP: Record<CampoContactoErp, string> = {
  cell_number: 'Telefono',
  personal_email: 'Correo personal',
  current_address: 'Direccion',
  marital_status: 'Estado civil',
  person_to_be_contacted: 'Contacto de emergencia',
  relation: 'Parentesco',
  emergency_phone_number: 'Telefono de emergencia',
};

const ESTADO_CIVIL_ERP: Record<string, string> = {
  soltero: 'Single',
  soltera: 'Single',
  casado: 'Married',
  casada: 'Married',
  divorciado: 'Divorced',
  divorciada: 'Divorced',
  viudo: 'Widowed',
  viuda: 'Widowed',
};

/** 'Casado' → 'Married'. "Union libre" no existe en el ERP: no se manda. */
export function estadoCivilHaciaErp(v: string | null | undefined): string | null {
  if (!v) return null;
  return ESTADO_CIVIL_ERP[sinTildes(v).trim().toLowerCase()] ?? null;
}

/** Lo que el ERP acepta en un campo de teléfono: dígitos y + - ( ) . , * # _, hasta 20. */
export function telefonoValidoErp(v: string): boolean {
  return /^[0-9 +_\-,.*#()]{1,20}$/.test(v.trim());
}

/** Un correo que el ERP acepta. */
export function correoValidoErp(v: string): boolean {
  return /^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$/.test(v.trim());
}

function sinTildes(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

function texto(v: string | null | undefined): string | null {
  const t = (v ?? '').replace(/\s+/g, ' ').trim();
  return t ? t : null;
}

/**
 * El contacto de la ficha en campos del ERP. Solo lo que tiene valor y el ERP
 * acepta: un dato vacío en la app no borra el del ERP, y un teléfono con
 * letras o un estado civil sin equivalente se quedan en la app.
 */
export function contactoHaciaErp(c: ContactoApp): ContactoErp {
  const salida: ContactoErp = {};
  const tel = texto(c.telefono);
  if (tel && telefonoValidoErp(tel)) salida.cell_number = tel;
  const correo = texto(c.emailPersonal)?.toLowerCase() ?? null;
  if (correo && correoValidoErp(correo)) salida.personal_email = correo;
  // La dirección conserva sus saltos de línea: solo se recorta.
  const dir = (c.direccion ?? '').trim();
  if (dir) salida.current_address = dir;
  const civil = estadoCivilHaciaErp(c.estadoCivil);
  if (civil) salida.marital_status = civil;
  const em = c.emergencia;
  const nombre = texto(em?.nombre);
  if (nombre) {
    salida.person_to_be_contacted = nombre;
    const par = texto(em?.parentesco);
    if (par) salida.relation = par;
    const telEm = texto(em?.telefono);
    if (telEm && telefonoValidoErp(telEm)) salida.emergency_phone_number = telEm;
  }
  return salida;
}

/** Solo los dígitos, sin el código de país de Bolivia. */
function digitos(v: string): string {
  const d = v.replace(/\D/g, '');
  return d.length > 8 && d.startsWith('591') ? d.slice(3) : d;
}

/** Sin mayúsculas, tildes ni espacios de más: "MARIA  PÉREZ" = "Maria Perez". */
function comparable(v: string): string {
  return sinTildes(v).replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Si el valor de la app y el del ERP son el mismo dato (aunque estén escritos distinto). */
export function mismoValorErp(campo: CampoContactoErp, app: string, erp: string | null | undefined): boolean {
  if (!erp) return false;
  if (campo === 'cell_number' || campo === 'emergency_phone_number') return digitos(app) === digitos(erp);
  return comparable(app) === comparable(erp);
}

/** Lo que hay que escribir en el ERP: los campos de la app que el ERP no tiene igual. */
export function diferenciasContacto(app: ContactoErp, erp: Partial<Record<CampoContactoErp, string | null>>): ContactoErp {
  const salida: ContactoErp = {};
  for (const campo of CAMPOS_CONTACTO_ERP) {
    const v = app[campo];
    if (v && !mismoValorErp(campo, v, erp[campo])) salida[campo] = v;
  }
  return salida;
}

/**
 * Lo que ERPNext exige para guardar un empleado y le falta a este. Mientras
 * falte, el ERP rechaza cualquier cambio en esa ficha (el contacto incluido):
 * hay que completarlo en el ERP, que es el dueño de esos datos.
 */
export function faltanObligatoriosErp(e: {
  gender?: string | null;
  date_of_birth?: string | null;
  date_of_joining?: string | null;
}): string[] {
  const faltan: string[] = [];
  if (!e.gender) faltan.push('género');
  if (!e.date_of_birth) faltan.push('fecha de nacimiento');
  if (!e.date_of_joining) faltan.push('fecha de ingreso');
  return faltan;
}
