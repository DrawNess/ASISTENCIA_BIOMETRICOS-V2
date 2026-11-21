/**
 * El canal de personas del ERP (2026-11-21,
 * `gemmatex_inventory.rrhh.people_integration.integration_people`): los datos de
 * cada persona, el organigrama y las unidades, todo del ERP. La app los lee y no
 * los edita: el ERP manda (decision del usuario: «todo debemos traerlo de ERP»).
 * Lo que es de la app (sede donde marca, pin, horario, cuenta y rol) no viaja.
 */

export interface CiCanal {
  number: string | null;
  complement: string | null;
  place: string | null;
}

export interface ContactoCanal {
  order: number | null;
  name: string | null;
  relation: string | null;
  phone: string | null;
  phone_alt: string | null;
}

export interface PersonaCanal {
  employee: string;
  company: string | null;
  modified: string | null;
  name: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  status: string | null;
  active: boolean;
  date_of_joining: string | null;
  relieving_date: string | null;
  date_of_birth: string | null;
  gender: string | null;
  ci: CiCanal | null;
  phones: { personal: string | null; corporate: string | null; other: string[] } | null;
  emails: { company: string | null; personal: string | null } | null;
  emergency: ContactoCanal[];
  designation: string | null;
  unit: string | null;
  unit_label: string | null;
  area: string | null;
  position: string | null;
  position_title_base: string | null;
  photo: { sha256: string; size: number; mime: string } | null;
}

export interface PuestoCanal {
  id: string;
  title: string;
  title_base: string | null;
  scope: string | null;
  parent: string | null;
  level: string | null;
  tier: number | null;
  area: string | null;
  relation: string | null;
  employees: string[];
  is_head: boolean;
  heads_area: boolean;
}

export interface UnidadCanal {
  id: string;
  label: string;
  active: boolean;
}

export interface CanalPersonas {
  version: string;
  company: string | null;
  people: PersonaCanal[];
  positions: PuestoCanal[];
  units: UnidadCanal[];
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const objeto = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/**
 * Lee la respuesta del ERP. 'sin_cambios' si el ERP dice que la version que la
 * app tiene sigue vigente. Lanza un error si falta lo minimo (version y la
 * lista de personas): con media respuesta la app podria creer que alguien ya
 * no esta en el ERP.
 */
export function leerCanalPersonas(r: unknown): CanalPersonas | 'sin_cambios' {
  const o = objeto(r);
  if (!o) throw new Error('El canal de personas respondió algo que no se pudo leer');
  if (o.unchanged === true || o.unchanged === 1) return 'sin_cambios';
  const version = texto(o.version);
  if (!version || !Array.isArray(o.people)) throw new Error('El canal de personas vino sin versión o sin personas');
  const people = lista(o.people).flatMap((x): PersonaCanal[] => {
    const p = objeto(x);
    const employee = texto(p?.employee);
    if (!p || !employee) return [];
    const ci = objeto(p.ci);
    const phones = objeto(p.phones);
    const emails = objeto(p.emails);
    const photo = objeto(p.photo);
    return [
      {
        employee,
        company: texto(p.company),
        modified: texto(p.modified),
        name: texto(p.name),
        first_name: texto(p.first_name),
        middle_name: texto(p.middle_name),
        last_name: texto(p.last_name),
        status: texto(p.status),
        active: p.active === true || p.active === 1,
        date_of_joining: texto(p.date_of_joining),
        relieving_date: texto(p.relieving_date),
        date_of_birth: texto(p.date_of_birth),
        gender: texto(p.gender),
        ci: ci ? { number: texto(ci.number), complement: texto(ci.complement), place: texto(ci.place) } : null,
        phones: phones
          ? {
              personal: texto(phones.personal),
              corporate: texto(phones.corporate),
              other: lista(phones.other).map(texto).filter((t): t is string => !!t),
            }
          : null,
        emails: emails ? { company: texto(emails.company), personal: texto(emails.personal) } : null,
        emergency: lista(p.emergency).flatMap((c): ContactoCanal[] => {
          const k = objeto(c);
          if (!k || !texto(k.name)) return [];
          return [
            {
              order: typeof k.order === 'number' ? k.order : null,
              name: texto(k.name),
              relation: texto(k.relation),
              phone: texto(k.phone),
              phone_alt: texto(k.phone_alt),
            },
          ];
        }),
        designation: texto(p.designation),
        unit: texto(p.unit),
        unit_label: texto(p.unit_label),
        area: texto(p.area),
        position: texto(p.position),
        position_title_base: texto(p.position_title_base),
        photo:
          photo && texto(photo.sha256)
            ? { sha256: texto(photo.sha256)!, size: Number(photo.size) || 0, mime: texto(photo.mime) ?? 'image/jpeg' }
            : null,
      },
    ];
  });
  const positions = lista(o.positions).flatMap((x): PuestoCanal[] => {
    const p = objeto(x);
    const id = texto(p?.id);
    const title = texto(p?.title);
    if (!p || !id || !title) return [];
    return [
      {
        id,
        title,
        title_base: texto(p.title_base),
        scope: texto(p.scope),
        parent: texto(p.parent),
        level: texto(p.level),
        tier: typeof p.tier === 'number' ? p.tier : null,
        area: texto(p.area),
        relation: texto(p.relation),
        employees: lista(p.employees).map(texto).filter((t): t is string => !!t),
        is_head: p.is_head === true || p.is_head === 1,
        heads_area: p.heads_area === true || p.heads_area === 1,
      },
    ];
  });
  const units = lista(o.units).flatMap((x): UnidadCanal[] => {
    const u = objeto(x);
    const id = texto(u?.id);
    if (!u || !id) return [];
    return [{ id, label: texto(u.label) ?? id, active: u.active !== false && u.active !== 0 }];
  });
  return { version, company: texto(o.company), people, positions, units };
}

/** El carnet como lo muestra la app: «9998242-1A LP». null si no tiene numero. */
export function ciComoTexto(ci: CiCanal | null | undefined): string | null {
  if (!ci?.number) return null;
  return `${ci.number}${ci.complement ? `-${ci.complement}` : ''}${ci.place ? ` ${ci.place}` : ''}`;
}

/**
 * El cargo de la persona: el de su puesto en el organigrama (manda el
 * organigrama, decision del 2026-11-21). Sin puesto, el de su ficha del ERP.
 * null si no tiene ninguno: la app conserva el que tenga.
 */
export function cargoDelCanal(p: Pick<PersonaCanal, 'position_title_base' | 'designation'>): string | null {
  return p.position_title_base ?? p.designation ?? null;
}

/** El telefono de la persona: el personal; si no tiene, el corporativo. */
export function telefonoDelCanal(p: Pick<PersonaCanal, 'phones'>): string | null {
  return p.phones?.personal ?? p.phones?.corporate ?? null;
}

/** Los contactos de emergencia en el orden del ERP (1 = principal). */
export function contactosDelCanal(p: Pick<PersonaCanal, 'emergency'>): Array<{
  orden: number;
  nombre: string;
  parentesco: string | null;
  telefono: string | null;
  telefonoAlt: string | null;
}> {
  return [...p.emergency]
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
    .map((c, i) => ({
      orden: i + 1,
      nombre: c.name!,
      parentesco: c.relation,
      telefono: c.phone,
      telefonoAlt: c.phone_alt,
    }));
}

/**
 * Las fichas a las que se aplican los datos del ERP: con varias fichas de la
 * app para la misma persona del ERP (fichas dobles), solo las activas; las
 * inactivas guardan el vinculo para el historial. Si ninguna esta activa, todas.
 */
export function fichasAAplicar<T extends { erpEmpleado: string | null; empleado: { activo: boolean } }>(vinculos: T[]): T[] {
  const conActiva = new Set(vinculos.filter((v) => v.empleado.activo).map((v) => v.erpEmpleado));
  return vinculos.filter((v) => v.empleado.activo || !conActiva.has(v.erpEmpleado));
}
