import { describe, expect, it } from 'vitest';
import { asuetosNuevosPorPersona, indiceAsuetos, leerAsuetosErp, tramosSinAsueto, type AsuetoErp } from './erp-asuetos';

const base = {
  version: 'v1',
  generated_at: '2026-11-18 10:00:00',
  rules: { holiday_over_asueto: true, asueto_keeps_vacation: true },
  asuetos: [
    { id: 'CAL-00001', name: 'Aniversario', detail: 'Aniversario de la empresa', official: 0, date_from: '2026-11-10', date_to: '2026-11-10', full_day: 1, start_time: null, end_time: null, units: [], audience: 'Todos', employees: ['HR-EMP-00001', 'HR-EMP-00002'] },
    { id: 'CAL-00002', name: 'Tarde libre', detail: null, official: 0, date_from: '2026-11-12', date_to: '2026-11-12', full_day: 0, start_time: '13:00:00', end_time: '18:30', units: ['CBBA'], audience: null, employees: ['HR-EMP-00002'] },
  ],
};

describe('leerAsuetosErp', () => {
  it('lee los asuetos y las reglas', () => {
    const r = leerAsuetosErp(base);
    expect(r.ok && !r.sinCambios).toBe(true);
    if (!r.ok || r.sinCambios) return;
    expect(r.asuetos.reglas).toEqual({ feriadoSobreAsueto: true, asuetoConservaVacacion: true });
    expect(r.asuetos.asuetos[0]).toMatchObject({ id: 'CAL-00001', diaCompleto: true, horaDesde: null, empleados: ['HR-EMP-00001', 'HR-EMP-00002'] });
    expect(r.asuetos.asuetos[1]).toMatchObject({ diaCompleto: false, horaDesde: '13:00', horaHasta: '18:30', unidades: ['CBBA'] });
  });

  it('sin cambios devuelve solo la version', () => {
    expect(leerAsuetosErp({ version: 'v1', unchanged: true })).toEqual({ ok: true, sinCambios: true, version: 'v1' });
  });

  it('rechaza un asueto por horas sin horas, fechas al reves o ids repetidos', () => {
    const malo = (cambio: object) => leerAsuetosErp({ ...base, asuetos: [{ ...base.asuetos[1], ...cambio }] });
    expect(malo({ start_time: null }).ok).toBe(false);
    expect(malo({ date_to: '2026-11-01' }).ok).toBe(false);
    expect(leerAsuetosErp({ ...base, asuetos: [base.asuetos[0], base.asuetos[0]] }).ok).toBe(false);
    expect(leerAsuetosErp({ asuetos: [] }).ok).toBe(false);
  });

  it('una lista vacia es valida: ya no hay asuetos', () => {
    const r = leerAsuetosErp({ ...base, asuetos: [] });
    expect(r.ok && !r.sinCambios && r.asuetos.asuetos.length).toBe(0);
  });
});

describe('indiceAsuetos', () => {
  const r = leerAsuetosErp(base);
  const asuetos = r.ok && !r.sinCambios ? r.asuetos.asuetos : [];
  const de = indiceAsuetos(asuetos);

  it('da el asueto de la persona ese dia, y nada a quien no lo tiene', () => {
    expect(de('HR-EMP-00001', '2026-11-10')?.id).toBe('CAL-00001');
    expect(de('HR-EMP-00003', '2026-11-10')).toBeNull();
    expect(de('HR-EMP-00001', '2026-11-11')).toBeNull();
    expect(de(null, '2026-11-10')).toBeNull();
  });

  it('con dos el mismo dia, el de dia completo', () => {
    const doble: AsuetoErp[] = [...asuetos, { ...asuetos[0]!, id: 'CAL-00003', desde: '2026-11-12', hasta: '2026-11-12', empleados: ['HR-EMP-00002'] }];
    expect(indiceAsuetos(doble)('HR-EMP-00002', '2026-11-12')?.id).toBe('CAL-00003');
  });
});

describe('asuetosNuevosPorPersona', () => {
  const r = leerAsuetosErp(base);
  const ahora = r.ok && !r.sinCambios ? r.asuetos.asuetos : [];

  it('la primera vez, todos son nuevos para cada persona', () => {
    const n = asuetosNuevosPorPersona([], ahora);
    expect(n.get('HR-EMP-00002')?.map((a) => a.id)).toEqual(['CAL-00001', 'CAL-00002']);
  });

  it('lo que no cambio no se vuelve a avisar; una persona agregada o una fecha cambiada si', () => {
    expect(asuetosNuevosPorPersona(ahora, ahora).size).toBe(0);
    const otraFecha = ahora.map((a) => (a.id === 'CAL-00001' ? { ...a, desde: '2026-11-11', hasta: '2026-11-11' } : a));
    expect([...asuetosNuevosPorPersona(ahora, otraFecha).keys()].sort()).toEqual(['HR-EMP-00001', 'HR-EMP-00002']);
    const conOtra = ahora.map((a) => (a.id === 'CAL-00002' ? { ...a, empleados: [...a.empleados, 'HR-EMP-00009'] } : a));
    expect([...asuetosNuevosPorPersona(ahora, conOtra).keys()]).toEqual(['HR-EMP-00009']);
  });
});

describe('tramosSinAsueto', () => {
  const asueto = (dias: string[]) => (f: string) => dias.includes(f);

  it('sin asuetos, el tramo entero', () => {
    expect(tramosSinAsueto('2026-11-09', '2026-11-14', asueto([]))).toEqual([{ desde: '2026-11-09', hasta: '2026-11-14' }]);
  });

  it('un asueto en medio parte la vacacion en dos', () => {
    expect(tramosSinAsueto('2026-11-09', '2026-11-14', asueto(['2026-11-10']))).toEqual([
      { desde: '2026-11-09', hasta: '2026-11-09' },
      { desde: '2026-11-11', hasta: '2026-11-14' },
    ]);
  });

  it('en una punta la acorta; si todo es asueto no queda nada', () => {
    expect(tramosSinAsueto('2026-11-10', '2026-11-12', asueto(['2026-11-10', '2026-11-12']))).toEqual([{ desde: '2026-11-11', hasta: '2026-11-11' }]);
    expect(tramosSinAsueto('2026-11-14', '2026-11-14', asueto(['2026-11-14']))).toEqual([]);
  });
});
