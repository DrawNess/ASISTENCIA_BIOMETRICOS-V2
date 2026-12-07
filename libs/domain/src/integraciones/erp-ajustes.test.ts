import { describe, expect, it } from 'vitest';
import { indiceAjustesErp, leerAjustesErp, reglasSancionDeErp } from './erp-ajustes';
import { sancionPorAtrasos } from '../planilla/sanciones';

const semana = (entre: Array<{ start: string; end: string }>, sabado: Array<{ start: string; end: string }>) =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    works: day < 6,
    blocks: day < 5 ? entre : day === 5 ? sabado : [],
  }));

const RESPUESTA = {
  version: 'f532c0a27510ab1c',
  generated_at: '2026-11-15 22:10:00',
  company: 'GEMMATEX',
  schedules: [
    { id: 'HOR-0001', name: 'Horario general', days: semana([{ start: '08:40', end: '13:00' }, { start: '14:00', end: '18:30' }], [{ start: '09:00', end: '13:00' }]) },
    { id: 'HOR-0006', name: 'SATELITE-HORARIO', days: semana([{ start: '09:10:00', end: '13:00:00' }, { start: '13:30', end: '18:30' }], [{ start: '09:10', end: '13:00' }]) },
  ],
  employees: [
    {
      employee: 'HR-EMP-00017',
      active: true,
      unit: 'Satélite - G',
      unit_label: 'Satélite',
      designation: 'Costurera',
      exempt: false,
      exempt_periods: [],
      periods: [
        { from: '2026-12-01', to: null, schedule: 'HOR-0001', source: 'Persona' },
        { from: '2026-11-16', to: '2026-11-30', schedule: 'HOR-0006', source: 'Unidad' },
      ],
      hour_bank: [
        { id: 'RRHH-BH-2026-0001', from: '2026-11-23', to: '2026-11-27', weekdays: [0, 1, 6], blocks: [{ start: '07:00', end: '15:00' }], status: 'Approved', cancelled_at: null },
        { id: 'RRHH-BH-2026-0002', from: '2026-11-18', to: '2026-11-18', weekdays: [2], blocks: [{ start: '10:00', end: '19:00' }], status: 'Cancelled', cancelled_at: '2026-11-17 10:00:00' },
      ],
    },
    { employee: 'HR-EMP-00002', active: true, unit: 'Almacén Principal - G', exempt: true, exempt_periods: [{ from: '2026-11-16', to: null }], periods: [{ from: '2026-11-16', to: null, schedule: 'HOR-0001', source: 'Empresa' }], hour_bank: [] },
    { employee: 'HR-EMP-00003', active: true, unit: null, periods: [], hour_bank: [] },
  ],
  tolerance: [
    { from: '2026-12-01', entry_minutes: 10, lunch_minutes: 5, entry_window: 180, lunch_window: 90, exit_window: 180 },
    { from: null, entry_minutes: 5, lunch_minutes: 0, entry_window: 180, lunch_window: 90, exit_window: 180 },
  ],
  holidays: [
    { id: 'FER-1', date: '2026-12-25', name: 'Navidad', surcharge: 2, units: [] },
    { id: 'FER-2', date: '2026-11-20', name: 'Aniversario de El Alto', surcharge: 2, units: ['Satélite - G'] },
  ],
  rules: [
    {
      from: null,
      absence_after: 30,
      late_scale: [
        { min_from: 121, min_to: null, days: 4 },
        { min_from: 1, min_to: 30, days: 0 },
        { min_from: 31, min_to: 45, days: 0.5 },
        { min_from: 46, min_to: 60, days: 1 },
        { min_from: 61, min_to: 90, days: 2 },
        { min_from: 91, min_to: 120, days: 3 },
      ],
      half_absence_days: 1,
      full_absence_days: 2,
      omission_scale: [{ count_from: 1, days: 0.5 }],
      late_repeat: [],
    },
  ],
};

const leer = (r: unknown) => {
  const x = leerAjustesErp(r);
  if (!x.ok) throw new Error(x.error);
  return indiceAjustesErp(x.ajustes);
};

describe('ajustes de asistencia del ERP (ADR-116)', () => {
  const idx = leer(RESPUESTA);

  it('antes del primer tramo el ERP no manda: vale la cadena de la app', () => {
    expect(idx.horario('HR-EMP-00017', '2026-11-15')).toBeNull();
    expect(idx.horario('HR-EMP-00003', '2026-11-20')).toBeNull(); // sin tramos
    expect(idx.horario('HR-EMP-99999', '2026-11-20')).toBeNull(); // no esta en el ERP
    expect(idx.horario(null, '2026-11-20')).toBeNull(); // sin vinculo
  });

  it('cada dia toma el tramo que lo cubre y las horas van en HH:MM', () => {
    expect(idx.horario('HR-EMP-00017', '2026-11-17')).toEqual({
      nombre: 'SATELITE-HORARIO',
      bloques: [{ inicio: '09:10', fin: '13:00' }, { inicio: '13:30', fin: '18:30' }],
      banco: null,
    });
    expect(idx.horario('HR-EMP-00017', '2026-12-01')?.nombre).toBe('Horario general');
    expect(idx.horario('HR-EMP-00017', '2026-11-21')?.bloques).toEqual([{ inicio: '09:10', fin: '13:00' }]); // sabado
    expect(idx.horario('HR-EMP-00017', '2026-11-22')?.bloques).toEqual([]); // domingo
  });

  it('el banco de horas cambia las horas de los dias pactados que se trabajan', () => {
    const lunes = idx.horario('HR-EMP-00017', '2026-11-23');
    expect(lunes).toEqual({ nombre: 'SATELITE-HORARIO', bloques: [{ inicio: '07:00', fin: '15:00' }], banco: 'RRHH-BH-2026-0001' });
    expect(idx.horario('HR-EMP-00017', '2026-11-25')?.banco).toBeNull(); // miercoles no esta en weekdays
    expect(idx.horario('HR-EMP-00017', '2026-11-30')?.banco).toBeNull(); // fuera del rango
  });

  it('un banco de horas anulado no cambia nada', () => {
    expect(idx.horario('HR-EMP-00017', '2026-11-18')?.banco).toBeNull();
  });

  it('personal de confianza por tramos', () => {
    expect(idx.exento('HR-EMP-00002', '2026-11-15')).toBe(false);
    expect(idx.exento('HR-EMP-00002', '2026-11-16')).toBe(true);
    expect(idx.exento('HR-EMP-00017', '2026-11-16')).toBe(false);
    expect(idx.exento(null, '2026-11-16')).toBe(false);
  });

  it('feriado de toda la empresa y feriado de una unidad', () => {
    expect(idx.feriado('HR-EMP-00002', '2026-12-25')?.nombre).toBe('Navidad');
    expect(idx.feriado(null, '2026-12-25')?.nombre).toBe('Navidad');
    expect(idx.feriado('HR-EMP-00017', '2026-11-20')?.nombre).toBe('Aniversario de El Alto');
    expect(idx.feriado('HR-EMP-00002', '2026-11-20')).toBeNull();
    expect(idx.feriado(null, '2026-11-20')).toBeNull();
  });

  it('la tolerancia y las reglas rigen desde su fecha', () => {
    expect(idx.tolerancia('2026-11-30')?.entradaMin).toBe(5);
    expect(idx.tolerancia('2026-12-01')?.entradaMin).toBe(10);
    expect(idx.reglas('2026-10-31')?.minutosInasistencia).toBe(30);
  });

  it('la escala del ERP da lo mismo que la del reglamento', () => {
    const r = reglasSancionDeErp(idx.reglas('2026-11-30')!);
    expect([0, 30, 31, 45, 46, 60, 61, 90, 91, 120, 121, 500].map((m) => sancionPorAtrasos(m, r.escalaAtrasos))).toEqual([0, 0, 0.5, 0.5, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(r.sancionMedioDia).toBe(1);
    expect(r.sancionDia).toBe(2);
    expect(Object.keys(idx.reglas('2026-11-30')!.sinAplicar).sort()).toEqual(['late_repeat', 'omission_scale']);
  });

  it('una respuesta que no cuadra se rechaza entera', () => {
    const mal = (cambio: (r: typeof RESPUESTA) => void) => {
      const copia = structuredClone(RESPUESTA);
      cambio(copia);
      return leerAjustesErp(copia);
    };
    expect(mal((r) => (r.employees[0]!.periods![0]!.schedule = 'HOR-9999'))).toMatchObject({ ok: false, error: expect.stringContaining('HOR-9999') });
    expect(mal((r) => (r.schedules[0]!.days[0]!.blocks[0]!.start = '25:00'))).toMatchObject({ ok: false });
    expect(mal((r) => (r.version = ''))).toMatchObject({ ok: false });
    expect(mal((r) => (r.holidays[0]!.date = '25/12/2026'))).toMatchObject({ ok: false });
    expect(leerAjustesErp(null)).toMatchObject({ ok: false });
  });
});

describe('reglas de solicitudes y documentos del ERP (ADR-117)', () => {
  const SHA = 'a'.repeat(64);
  const con = (extra: Record<string, unknown>) => leerAjustesErp({ ...RESPUESTA, ...extra });
  const REGLAS = {
    vacation: [
      { from: null, diasHabiles: 'horario', permitirAdelanto: true, alertaGestiones: 2, cruceAlCumplir: true, diasAnticipacion: 3, min_fraction_days: 7, half_days: true },
      { from: '2026-12-01', diasAnticipacion: 5 },
    ],
    advance_and_loan: [
      {
        from: null,
        activas: true,
        anticipo: { abierto: true, diaDesde: 1, diaHasta: 20, porMes: 1, antiguedadDias: 90, pctSueldo: 50, topeBs: null },
        prestamo: { abierto: true, cuotasMaximas: 12, antiguedadDias: 180, cuotaPctSueldo: null, maxBs: 5000, unoActivo: true },
        mensajeBloqueo: 'Cerrado por inventario',
        bloqueados: [{ employee: 'HR-EMP-00017', motivo: 'Periodo de prueba' }],
      },
    ],
    overtime: [{ from: '2026-11-20', diasMes: 30, horasDia: 8, recargoExtra: 100, recargoDescanso: 200, topeDiaHoras: 2, topeAplicaFestivos: false, minimoMin: 30, redondeoMin: 0, plazoDias: 30, soloDespuesSalida: true, aprobacionJefe: true, max_month_hours: 200 }],
  };
  const DOC = {
    id: 'GD-002',
    code: 'RRHH_LEG_001',
    title: 'Reglamento interno',
    description: 'Vigente desde 2026',
    category: 'Reglamento',
    version: '3',
    issued: '2026-01-15',
    order: 1,
    archived: false,
    audience: { roles: ['trabajador', 'jefe_area'], designations: [], units: ['Satélite - G'], areas: ['Operaciones'] },
    file: { name: 'reglamento.pdf', size: 12345, sha256: SHA.toUpperCase(), mime: 'application/pdf' },
    modified: '2026-11-16 08:00:00',
  };

  it('un ERP que no las manda deja null: rigen las de la app', () => {
    const r = leerAjustesErp(RESPUESTA);
    if (!r.ok) throw new Error(r.error);
    expect(r.ajustes.reglasSolicitudes).toBeNull();
    expect(r.ajustes.documentos).toBeNull();
    const i = indiceAjustesErp(r.ajustes);
    expect(i.reglasVacaciones('2026-11-16')).toBeNull();
    expect(i.reglasHorasExtra('2026-11-16')).toBeNull();
  });

  it('lee las versiones con su fecha y guarda aparte lo que la app no aplica', () => {
    const r = con({ request_rules: REGLAS });
    if (!r.ok) throw new Error(r.error);
    const i = indiceAjustesErp(r.ajustes);
    expect(i.reglasVacaciones('2026-11-16')).toMatchObject({ desde: null, reglas: { diasAnticipacion: 3, diasHabiles: 'horario' }, sinAplicar: { min_fraction_days: 7, half_days: true } });
    expect(i.reglasVacaciones('2026-12-01')?.reglas).toEqual({ diasAnticipacion: 5 });
    const f = i.reglasFinanzas('2026-11-16')?.reglas;
    expect(f?.anticipo).toMatchObject({ diaHasta: 20, pctSueldo: 50, topeBs: null });
    expect(f?.prestamo).toMatchObject({ maxBs: 5000, unoActivo: true });
    expect(f?.bloqueados).toEqual([{ empleado: 'HR-EMP-00017', motivo: 'Periodo de prueba' }]);
  });

  it('el tope de la indemnización, la ventana de sanciones y lo de cada persona (2026-12-07)', () => {
    const conPrestamo = {
      ...REGLAS,
      advance_and_loan: [{ from: '2026-12-07', activas: true, prestamo: { topeIndemnizacion: true, sinSancionMeses: 6 } }],
    };
    const [p17, p02, p03] = RESPUESTA.employees;
    const r = con({
      request_rules: conPrestamo,
      employees: [
        { ...p17, loan: { indemnity_bs: null, sanction: { date: '2026-10-02' } } },
        { ...p02, loan: { indemnity_bs: 12500.5, sanction: null } },
        p03,
      ],
    });
    if (!r.ok) throw new Error(r.error);
    const i = indiceAjustesErp(r.ajustes);
    expect(i.reglasFinanzas('2026-12-07')?.reglas.prestamo).toEqual({ topeIndemnizacion: true, sinSancionMeses: 6 });
    expect(i.persona('HR-EMP-00017')?.prestamo).toEqual({ indemnizacionBs: null, sancion: '2026-10-02' });
    expect(i.persona('HR-EMP-00002')?.prestamo).toEqual({ indemnizacionBs: 12500.5, sancion: null });
    expect(i.persona('HR-EMP-00003')?.prestamo).toBeUndefined();
    const malo = con({ request_rules: { ...REGLAS, advance_and_loan: [{ from: null, prestamo: { sinSancionMeses: 2.5 } }] } });
    expect(malo.ok).toBe(false);
  });

  it('antes de la primera version con fecha todavia rigen las reglas de la app', () => {
    const r = con({ request_rules: REGLAS });
    if (!r.ok) throw new Error(r.error);
    const i = indiceAjustesErp(r.ajustes);
    expect(i.reglasHorasExtra('2026-11-19')).toBeNull();
    expect(i.reglasHorasExtra('2026-11-20')?.reglas).toMatchObject({ recargoDescanso: 200, maxHorasMes: 200 });
  });

  it('un valor fuera de rango rechaza la version entera', () => {
    const mal = con({ request_rules: { ...REGLAS, vacation: [{ from: null, diasAnticipacion: 90 }] } });
    expect(mal.ok).toBe(false);
    const mal2 = con({ request_rules: { ...REGLAS, overtime: [{ from: null, aprobacionJefe: 'si' }] } });
    expect(mal2.ok).toBe(false);
  });

  it('lee los documentos con su categoria, audiencia y archivo', () => {
    const r = con({ documents: [DOC, { id: 'GD-003', title: 'Manual viejo', category: 'Algo raro', archived: 1 }] });
    if (!r.ok) throw new Error(r.error);
    const [d, viejo] = r.ajustes.documentos!;
    expect(d).toMatchObject({ id: 'GD-002', codigo: 'RRHH_LEG_001', categoria: 'reglamento', orden: 1, archivado: false, emitido: '2026-01-15' });
    expect(d!.audiencia).toEqual({ roles: ['trabajador', 'jefe_area'], cargos: [], unidades: ['Satélite - G'], areas: ['Operaciones'] });
    expect(d!.archivo).toEqual({ nombre: 'reglamento.pdf', tamano: 12345, sha256: SHA, mime: 'application/pdf' });
    expect(viejo).toMatchObject({ categoria: 'otro', archivado: true, archivo: null });
  });

  it('rechaza un rol desconocido, un publicado sin archivo y un id repetido', () => {
    expect(con({ documents: [{ ...DOC, audience: { roles: ['gerente'] } }] }).ok).toBe(false);
    expect(con({ documents: [{ ...DOC, file: null }] }).ok).toBe(false);
    expect(con({ documents: [{ ...DOC, file: { ...DOC.file, sha256: 'corto' } }] }).ok).toBe(false);
    expect(con({ documents: [DOC, DOC] }).ok).toBe(false);
  });

  it('lee el area de cada persona', () => {
    const r = leerAjustesErp({ ...RESPUESTA, employees: RESPUESTA.employees.map((e, n) => (n === 0 ? { ...e, area: 'Operaciones' } : e)) });
    if (!r.ok) throw new Error(r.error);
    expect(r.ajustes.personas[0]!.area).toBe('Operaciones');
    expect(r.ajustes.personas[1]!.area).toBeNull();
  });
});
