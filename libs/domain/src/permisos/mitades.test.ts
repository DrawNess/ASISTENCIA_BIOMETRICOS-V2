import { describe, expect, it } from 'vitest';
import { frenoMismoDia, sonLasDosMitades } from './mitades';

const medio = (mitad: string | null, fecha = '2026-11-20') => ({ fechaDesde: fecha, fechaHasta: fecha, medioDia: true, mitad });

describe('dos medios días el mismo día', () => {
  it('la mañana y la tarde del mismo día se completan', () => {
    expect(sonLasDosMitades(medio('manana'), medio('tarde'))).toBe(true);
    expect(sonLasDosMitades(medio('manana'), medio('manana'))).toBe(false);
    expect(sonLasDosMitades(medio('manana'), medio('tarde', '2026-11-21'))).toBe(false);
    expect(sonLasDosMitades(medio(null), medio('tarde'))).toBe(false);
  });

  it('deja pedir la otra mitad y frena lo demás con un aviso claro', () => {
    const base = { diaCorto: false, persona: true };
    expect(frenoMismoDia({ ...base, nuevo: medio('manana'), otros: [] })).toBeNull();
    expect(frenoMismoDia({ ...base, nuevo: medio('manana'), otros: [medio('tarde')] })).toBeNull();
    expect(frenoMismoDia({ ...base, nuevo: medio('tarde'), otros: [medio('tarde')] })).toBe(
      'Ese día ya tienes medio día por la tarde: se puede pedir medio día por la mañana.',
    );
    const diaEntero = { fechaDesde: '2026-11-20', fechaHasta: '2026-11-20', medioDia: false, mitad: null };
    expect(frenoMismoDia({ ...base, nuevo: diaEntero, otros: [medio('manana')] })).toMatch(/por la tarde\.$/);
    expect(frenoMismoDia({ ...base, nuevo: medio('tarde'), otros: [diaEntero] })).toMatch(/^Ya existe/);
    expect(frenoMismoDia({ ...base, nuevo: medio('tarde'), otros: [medio('manana'), medio('tarde')] })).toBe(
      'Ese día ya tienes medio día por la mañana y otro por la tarde.',
    );
    expect(frenoMismoDia({ ...base, nuevo: medio('manana'), otros: [medio(null)] })).toMatch(/RR\.HH\. tiene que corregirlo/);
    expect(frenoMismoDia({ ...base, diaCorto: true, nuevo: medio('manana'), otros: [medio('tarde')] })).toMatch(/no queda otra mitad/);
    expect(frenoMismoDia({ ...base, persona: false, nuevo: medio('tarde'), otros: [medio('tarde')] })).toMatch(/^Ese día ya tiene medio/);
  });
});
