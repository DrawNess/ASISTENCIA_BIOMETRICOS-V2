import { describe, expect, it } from 'vitest';
import { asignacionVacacionErp, deBajaEnErp, huellaAsignacion, type FichaVacacionErp } from './erp-vacaciones';

const ficha = (x: Partial<FichaVacacionErp>): FichaVacacionErp => ({
  empleadoId: 1,
  fechaIngreso: '2020-03-15',
  ganados: 75,
  ajustes: 0,
  tomados: 0,
  ...x,
});

describe('asignacionVacacionErp', () => {
  it('una ficha: ganados + ajustes, y el saldo descuenta lo tomado', () => {
    const r = asignacionVacacionErp([ficha({ ganados: 75, ajustes: -5, tomados: 30 })]);
    expect(r.problema).toBeNull();
    expect(r.asignacion).toEqual({ desde: '2020-03-15', dias: 70, ganados: 75, ajustes: -5, tomados: 30, saldo: 40 });
  });

  it('varias fichas de la misma persona: lo ganado una vez, ajustes y tomados sumados', () => {
    const r = asignacionVacacionErp([
      ficha({ empleadoId: 1, ganados: 30, ajustes: 2, tomados: 10 }),
      ficha({ empleadoId: 2, ganados: 30, ajustes: -1.5, tomados: 4.5 }),
    ]);
    expect(r.asignacion).toMatchObject({ dias: 30.5, ganados: 30, ajustes: 0.5, tomados: 14.5, saldo: 16 });
  });

  it('una ficha sin fecha junto a otra con fecha: usa la que tiene', () => {
    const r = asignacionVacacionErp([ficha({ empleadoId: 1, fechaIngreso: null, ganados: 0, tomados: 2 }), ficha({ empleadoId: 2, ganados: 15 })]);
    expect(r.asignacion).toMatchObject({ desde: '2020-03-15', dias: 15, tomados: 2, saldo: 13 });
  });

  it('sin fecha de ingreso no se manda', () => {
    expect(asignacionVacacionErp([ficha({ fechaIngreso: null, ganados: 0 })])).toEqual({ asignacion: null, problema: 'sin_fecha_ingreso' });
  });

  it('fichas con fechas de ingreso distintas no se mandan', () => {
    const r = asignacionVacacionErp([ficha({ empleadoId: 1 }), ficha({ empleadoId: 2, fechaIngreso: '2021-01-01' })]);
    expect(r).toEqual({ asignacion: null, problema: 'fechas_distintas' });
  });

  it('si los ajustes restan mas de lo ganado, el ERP no lo acepta', () => {
    expect(asignacionVacacionErp([ficha({ ganados: 15, ajustes: -20 })]).problema).toBe('negativa');
  });

  it('sin nada ganado ni ajustes todavia no hay nada que mandar', () => {
    expect(asignacionVacacionErp([ficha({ ganados: 0, tomados: 3 })])).toEqual({ asignacion: null, problema: null });
  });

  it('la huella cambia con la fecha o los dias', () => {
    expect(huellaAsignacion({ desde: '2020-03-15', dias: 70 })).toBe('2020-03-15|70');
    expect(huellaAsignacion({ desde: '2020-03-15', dias: 70.5 })).not.toBe(huellaAsignacion({ desde: '2020-03-15', dias: 70 }));
  });
});

describe('deBajaEnErp', () => {
  it('Left e Inactive son baja: su asignacion no se toca', () => {
    expect(deBajaEnErp('Left')).toBe(true);
    expect(deBajaEnErp('Inactive')).toBe(true);
    expect(deBajaEnErp('Active')).toBe(false);
    expect(deBajaEnErp(null)).toBe(false);
  });
});
