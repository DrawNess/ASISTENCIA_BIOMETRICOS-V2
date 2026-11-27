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
  /** «Otros cargos» del kardex (fase 4): en la misma sucursal. */
  other_positions: Array<{ designation: string | null; position: string | null; position_title_base: string | null }>;
  /**
   * Quien da la conformidad despues del jefe (2026-11-27, `links[].after_approval`): sus puestos y
   * las personas que los ocupan, tambien como cargo adicional. null = nadie.
   */
  after_approval: { positions: string[]; employees: string[] } | null;
  /**
   * Quien le da el visto bueno previo, persona por persona (`links[].prior_approval`). null = nadie;
   * undefined = el ERP no lo publica (version vieja del canal).
   */
  prior_approval?: { positions: string[]; employees: string[] } | null;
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
  /** Tiene la ultima palabra entre los jefes de una persona con varios cargos (hoy, Jefe Comercial). */
  final_say: boolean;
}

/**
 * Un vinculo del organigrama: `prior_approval` = el puesto `from` da el visto bueno previo al `to`;
 * `after_approval` = da su conformidad despues del jefe (se excluyen entre si).
 */
export interface VinculoCanal {
  from: string;
  to: string;
  prior_approval: boolean;
  after_approval: boolean;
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
  links: VinculoCanal[];
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const objeto = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** `{positions, employees}` del canal: null si no nombra a nadie. */
function quienes(v: unknown): { positions: string[]; employees: string[] } | null {
  const a = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  if (!a) return null;
  const nombres = (x: unknown) => (Array.isArray(x) ? x : []).map((t) => (typeof t === 'string' ? t.trim() : '')).filter((t) => !!t);
  const employees = nombres(a.employees);
  return employees.length ? { positions: nombres(a.positions), employees } : null;
}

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
        other_positions: lista(p.other_positions).flatMap((x) => {
          const o = objeto(x);
          return o ? [{ designation: texto(o.designation), position: texto(o.position), position_title_base: texto(o.position_title_base) }] : [];
        }),
        after_approval: quienes(p.after_approval),
        ...('prior_approval' in p ? { prior_approval: quienes(p.prior_approval) } : {}),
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
        final_say: p.final_say === true || p.final_say === 1,
      },
    ];
  });
  const units = lista(o.units).flatMap((x): UnidadCanal[] => {
    const u = objeto(x);
    const id = texto(u?.id);
    if (!u || !id) return [];
    return [{ id, label: texto(u.label) ?? id, active: u.active !== false && u.active !== 0 }];
  });
  const links = lista(o.links).flatMap((x): VinculoCanal[] => {
    const l = objeto(x);
    const from = texto(l?.from);
    const to = texto(l?.to);
    if (!l || !from || !to) return [];
    const prior = l.prior_approval === true || l.prior_approval === 1;
    return [{ from, to, prior_approval: prior, after_approval: !prior && (l.after_approval === true || l.after_approval === 1) }];
  });
  return { version, company: texto(o.company), people, positions, units, links };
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

// ---------- el catalogo de cargos desde el organigrama del ERP (fase 2) ----------

/** Un cargo del catalogo tal como lo dice el organigrama del ERP (sin lo que es de la app). */
export interface CargoDelOrganigrama {
  nombre: string;
  /** Nombre del area en el ERP. */
  area: string | null;
  /** Encabeza su area (el puesto mas alto de ella): `heads_area`. */
  jefatura: boolean;
  /** El cargo de su puesto superior. */
  reportaA: string | null;
  /** Clave del nivel de la app (gobierno, gerencia, estrategico, tactico, coordinacion, operativo_ejecucion). */
  nivel: string | null;
  relacion: 'jerarquica' | 'staff' | 'externa';
  /** Entre los jefes de alguien con varios cargos, este decide (`final_say`). */
  ultimaPalabra: boolean;
  /** El cargo que le da el visto bueno previo (links con `prior_approval`); null = ninguno. */
  vistoBuenoDe: string | null;
}

const NIVEL_POR_NUMERO: Record<string, string> = {
  '1': 'gerencia',
  '2': 'estrategico',
  '3': 'tactico',
  '4': 'coordinacion',
  '5': 'operativo_ejecucion',
};

/** «Nivel 3 · Táctico» → 'tactico'; «Gobierno» → 'gobierno'; «Staff · Sin nivel» → null. */
export function nivelDelErp(level: string | null): string | null {
  if (!level) return null;
  const n = /nivel\s*(\d)/i.exec(level)?.[1];
  if (n) return NIVEL_POR_NUMERO[n] ?? null;
  return /gobierno/i.test(level) ? 'gobierno' : null;
}

/** «Línea» → jerarquica; «Staff» → staff; «Asesoría externa» → externa. */
export function relacionDelErp(relation: string | null): CargoDelOrganigrama['relacion'] {
  if (relation && /staff/i.test(relation)) return 'staff';
  if (relation && /extern/i.test(relation)) return 'externa';
  return 'jerarquica';
}

/**
 * El catalogo de cargos de la app sale del organigrama del ERP: un cargo por
 * titulo sin sucursal (`title_base`), en el orden del organigrama. Un cargo con
 * puestos en varias sucursales toma el superior que mas se repite (con la
 * cadena por puesto, de la segunda etapa, queda exacto) y es jefatura si
 * alguno de sus puestos encabeza el area.
 */
export function catalogoDelOrganigrama(puestos: PuestoCanal[], vinculos: VinculoCanal[] = []): CargoDelOrganigrama[] {
  const base = (p: PuestoCanal) => p.title_base ?? p.title;
  const porId = new Map(puestos.map((p) => [p.id, p]));
  // El visto bueno previo de cada cargo: el cargo que mas se repite entre sus vinculos.
  const vistoBueno = new Map<string, Map<string, number>>();
  for (const l of vinculos) {
    const de = porId.get(l.from);
    const a = porId.get(l.to);
    if (!l.prior_approval || !de || !a || base(de) === base(a)) continue;
    const votos = vistoBueno.get(base(a)) ?? new Map<string, number>();
    votos.set(base(de), (votos.get(base(de)) ?? 0) + 1);
    vistoBueno.set(base(a), votos);
  }
  const grupos = new Map<string, PuestoCanal[]>();
  for (const p of puestos) {
    const k = base(p);
    grupos.set(k, [...(grupos.get(k) ?? []), p]);
  }
  return [...grupos.entries()].map(([nombre, ps]) => {
    const votos = new Map<string, number>();
    for (const p of ps) {
      const padre = p.parent ? porId.get(p.parent) : undefined;
      if (padre) votos.set(base(padre), (votos.get(base(padre)) ?? 0) + 1);
    }
    let reportaA: string | null = null;
    let mas = 0;
    for (const [k, n] of votos) {
      if (n > mas && k !== nombre) {
        reportaA = k;
        mas = n;
      }
    }
    const primero = ps[0]!;
    return {
      nombre,
      area: ps.find((p) => p.area)?.area ?? null,
      jefatura: ps.some((p) => p.heads_area),
      reportaA,
      nivel: nivelDelErp(primero.level),
      relacion: relacionDelErp(primero.relation),
      ultimaPalabra: ps.some((p) => p.final_say),
      vistoBuenoDe: [...(vistoBueno.get(nombre) ?? new Map<string, number>()).entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null,
    };
  });
}
