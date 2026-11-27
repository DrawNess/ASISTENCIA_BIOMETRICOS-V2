import { describe, expect, it } from 'vitest';
import { cargoDelCanal, catalogoDelOrganigrama, ciComoTexto, contactosDelCanal, fichasAAplicar, leerCanalPersonas, nivelDelErp, relacionDelErp, telefonoDelCanal } from './erp-canal-personas';

const persona = {
  employee: 'HR-EMP-00001',
  company: 'GEMMATEX',
  first_name: 'ANA',
  last_name: 'ROJAS',
  status: 'Active',
  active: true,
  ci: { number: '1234567', complement: null, place: 'LP' },
  phones: { personal: '', corporate: '70000000', other: [] },
  emergency: [
    { order: 2, name: 'Segundo', relation: 'Hermano', phone: '2', phone_alt: null },
    { order: 1, name: 'Primero', relation: 'Madre', phone: '1', phone_alt: null },
    { order: 3, name: '', relation: null, phone: null, phone_alt: null },
  ],
  designation: 'CAJERO',
  position: 'cajero-cbba',
  position_title_base: 'Cajero',
  photo: { sha256: 'abc', size: 10, mime: 'image/jpeg' },
};

describe('leerCanalPersonas', () => {
  it('lee personas, puestos y unidades', () => {
    const c = leerCanalPersonas({
      version: 'v1',
      company: 'GEMMATEX',
      people: [persona, { name: 'sin employee' }],
      positions: [{ id: 'cajero-cbba', title: 'Cajero — CBBA', title_base: 'Cajero', heads_area: 0, employees: ['HR-EMP-00001'] }],
      units: [{ id: 'SUCURSAL CBBA - GXD', label: 'SUCURSAL CBBA' }],
    });
    if (c === 'sin_cambios') throw new Error('no');
    expect(c.people).toHaveLength(1);
    expect(c.people[0]!.phones?.personal).toBeNull();
    expect(c.people[0]!.emergency).toHaveLength(2);
    expect(c.positions[0]!.heads_area).toBe(false);
    expect(c.units[0]!.active).toBe(true);
  });

  it('conformidad despues del jefe (after_approval)', () => {
    const c = leerCanalPersonas({
      version: 'v2',
      people: [
        { ...persona, after_approval: { positions: ['sucursal-lpz'], employees: ['HR-EMP-00036'] } },
        { ...persona, employee: 'HR-EMP-00002', after_approval: { positions: ['sucursal-lpz'], employees: [] } },
        { ...persona, employee: 'HR-EMP-00003' },
        { ...persona, employee: 'HR-EMP-00004', prior_approval: null },
      ],
      links: [
        { from: 'sucursal-lpz', to: 'digital', prior_approval: false, after_approval: true },
        { from: 'a', to: 'b', prior_approval: true, after_approval: true },
      ],
    });
    if (c === 'sin_cambios') throw new Error('no');
    expect(c.people[0]!.after_approval).toEqual({ positions: ['sucursal-lpz'], employees: ['HR-EMP-00036'] });
    // Sin nadie que la de, no hay conformidad; un ERP viejo no trae la clave.
    expect(c.people[1]!.after_approval).toBeNull();
    expect(c.people[2]!.after_approval).toBeNull();
    // El visto bueno por persona: sin la clave, el ERP no lo dice (undefined); null = no lo lleva.
    expect(c.people[2]!.prior_approval).toBeUndefined();
    expect(c.people[3]!.prior_approval).toBeNull();
    expect(c.links[0]).toMatchObject({ prior_approval: false, after_approval: true });
    // Se excluyen entre si: manda el visto bueno previo.
    expect(c.links[1]).toMatchObject({ prior_approval: true, after_approval: false });
  });

  it('sin cambios', () => {
    expect(leerCanalPersonas({ version: 'v1', unchanged: true })).toBe('sin_cambios');
  });

  it('media respuesta es un error, no una lista vacia', () => {
    expect(() => leerCanalPersonas({ version: 'v1' })).toThrow();
    expect(() => leerCanalPersonas({ people: [] })).toThrow();
    expect(() => leerCanalPersonas(null)).toThrow();
  });
});

describe('datos de la persona', () => {
  const c = leerCanalPersonas({ version: 'v', people: [persona] });
  const p = c === 'sin_cambios' ? null! : c.people[0]!;

  it('carnet con complemento y lugar', () => {
    expect(ciComoTexto(p.ci)).toBe('1234567 LP');
    expect(ciComoTexto({ number: '1234567', complement: '1A', place: 'LP' })).toBe('1234567-1A LP');
    expect(ciComoTexto({ number: null, complement: null, place: 'LP' })).toBeNull();
  });

  it('manda el puesto del organigrama; sin puesto, el cargo de la ficha', () => {
    expect(cargoDelCanal(p)).toBe('Cajero');
    expect(cargoDelCanal({ position_title_base: null, designation: 'CAJERO' })).toBe('CAJERO');
    expect(cargoDelCanal({ position_title_base: null, designation: null })).toBeNull();
  });

  it('telefono personal o, si no hay, el corporativo', () => {
    expect(telefonoDelCanal(p)).toBe('70000000');
  });

  it('contactos en el orden del ERP', () => {
    expect(contactosDelCanal(p).map((x) => [x.orden, x.nombre])).toEqual([
      [1, 'Primero'],
      [2, 'Segundo'],
    ]);
  });
});

describe('fichasAAplicar', () => {
  const v = (erp: string, activo: boolean, id: number) => ({ id, erpEmpleado: erp, empleado: { activo } });
  it('con fichas dobles, solo la activa', () => {
    const r = fichasAAplicar([v('A', false, 95), v('A', true, 106), v('B', true, 1), v('C', false, 2), v('C', false, 3)]);
    expect(r.map((x) => x.id)).toEqual([106, 1, 2, 3]);
  });
});

describe('catalogoDelOrganigrama', () => {
  const p = (id: string, title: string, parent: string | null, extra: Record<string, unknown> = {}) => ({
    id, title, title_base: title.split(' — ')[0]!, scope: null, parent, level: 'Nivel 5 · Operativo de ejecución', tier: 7,
    area: 'Operaciones', relation: 'Línea', employees: [], is_head: false, heads_area: false, ...extra,
  });
  it('un cargo por titulo sin sucursal, con el superior que mas se repite', () => {
    const c = catalogoDelOrganigrama([
      p('gg', 'Gerente General', null, { level: 'Nivel 1 · Dirección general', area: 'Gobierno y dirección' }),
      p('jo', 'Jefe de Operaciones', 'gg', { level: 'Nivel 2 · Estratégico', heads_area: true }),
      p('ell', 'Encargado de Almacén Llojeta', 'jo', { level: 'Nivel 3 · Táctico' }),
      p('esc', 'Encargado de Almacén — SCZ', 'jo', { level: 'Nivel 3 · Táctico' }),
      p('op1', 'Operador de Almacén — Llojeta', 'ell'),
      p('op2', 'Operador de Almacén — SCZ', 'esc'),
      p('op3', 'Operador de Almacén — CBBA', 'ell'),
      p('st', 'Líder de Innovación', 'gg', { level: 'Staff · Sin nivel', relation: 'Staff' }),
    ]);
    expect(c.map((x) => x.nombre)).toEqual([
      'Gerente General', 'Jefe de Operaciones', 'Encargado de Almacén Llojeta', 'Encargado de Almacén', 'Operador de Almacén', 'Líder de Innovación',
    ]);
    const op = c.find((x) => x.nombre === 'Operador de Almacén')!;
    expect(op.reportaA).toBe('Encargado de Almacén Llojeta');
    expect(op.nivel).toBe('operativo_ejecucion');
    expect(c.find((x) => x.nombre === 'Jefe de Operaciones')!.jefatura).toBe(true);
    expect(c.find((x) => x.nombre === 'Gerente General')!.nivel).toBe('gerencia');
    expect(c.find((x) => x.nombre === 'Líder de Innovación')!).toMatchObject({ relacion: 'staff', nivel: null });
  });

  it('ultima palabra y visto bueno previo de los vinculos', () => {
    const c = catalogoDelOrganigrama(
      [
        p('jc', 'Jefe Comercial', null, { final_say: true }),
        p('eo-scz', 'Encargado Operativo de Sucursal — SCZ', 'jc'),
        p('eo-cb', 'Encargado Operativo de Sucursal — CBBA', 'jc'),
        p('caj-scz', 'Cajero — SCZ', 'jc'),
        p('caj-cb', 'Cajero — CBBA', 'jc'),
      ],
      [
        { from: 'eo-scz', to: 'caj-scz', prior_approval: true, after_approval: false },
        { from: 'eo-cb', to: 'caj-cb', prior_approval: true, after_approval: false },
        { from: 'jc', to: 'eo-scz', prior_approval: false, after_approval: false },
      ],
    );
    expect(c.find((x) => x.nombre === 'Jefe Comercial')!.ultimaPalabra).toBe(true);
    expect(c.find((x) => x.nombre === 'Cajero')!.vistoBuenoDe).toBe('Encargado Operativo de Sucursal');
    expect(c.find((x) => x.nombre === 'Encargado Operativo de Sucursal')!.vistoBuenoDe).toBeNull();
  });

  it('niveles y relaciones del ERP', () => {
    expect(nivelDelErp('Gobierno')).toBe('gobierno');
    expect(nivelDelErp('Nivel 4 · Operativo de coordinación')).toBe('coordinacion');
    expect(nivelDelErp('Asesoría externa · Sin nivel')).toBeNull();
    expect(relacionDelErp('Asesoría externa')).toBe('externa');
    expect(relacionDelErp('Línea')).toBe('jerarquica');
  });
});
