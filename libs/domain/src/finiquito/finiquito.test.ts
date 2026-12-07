import { describe, expect, it } from 'vitest';
import { finiquitoEstimado, type EntradaFiniquito } from './finiquito';

const base = (x: Partial<EntradaFiniquito>): EntradaFiniquito => ({
  fechaIngreso: '2023-04-01',
  hoy: '2026-10-15',
  sueldo: 6000,
  aportesTrabajador: 12.71,
  vacacionesPendientes: 0,
  vacacionesProporcional: 0,
  ...x,
});
const concepto = (f: ReturnType<typeof finiquitoEstimado>, clave: string) => f!.conceptos.find((c) => c.clave === clave)!;

describe('finiquitoEstimado', () => {
  it('indemnización: un sueldo por año, meses en doceavos y días en 360 avos', () => {
    // 3 años, 6 meses y 14 días.
    const f = finiquitoEstimado(base({}))!;
    expect(f.antiguedad).toMatchObject({ anios: 3, meses: 6, dias: 14 });
    expect(concepto(f, 'indemnizacion').monto).toBe(Math.round(6000 * (3 + 6 / 12 + 14 / 360) * 100) / 100);
  });

  it('aguinaldo: doceavos de lo trabajado en el año', () => {
    // Del 1 de enero al 15 de octubre: 9 meses y 14 días.
    const f = finiquitoEstimado(base({}))!;
    expect(concepto(f, 'aguinaldo').monto).toBe(Math.round(((6000 * (9 + 14 / 30)) / 12) * 100) / 100);
  });

  it('vacaciones: pendientes más duodécimas, al haber diario', () => {
    const f = finiquitoEstimado(base({ vacacionesPendientes: 15, vacacionesProporcional: 6.25 }))!;
    expect(concepto(f, 'vacaciones').monto).toBe(Math.round((6000 / 30) * 21.25 * 100) / 100);
  });

  it('vacaciones tomadas de más restan, y lo avisa', () => {
    const f = finiquitoEstimado(base({ vacacionesPendientes: -3, vacacionesProporcional: 1 }))!;
    expect(concepto(f, 'vacaciones').monto).toBe(-400);
    expect(f.avisos).toContain('vacaciones_de_mas');
  });

  it('sueldo del mes: días trabajados del mes, menos aportes', () => {
    const f = finiquitoEstimado(base({}))!;
    expect(concepto(f, 'sueldo_mes').monto).toBe(Math.round((6000 / 30) * 15 * (1 - 0.1271) * 100) / 100);
  });

  it('menos de 90 días: sin indemnización ni aguinaldo', () => {
    const f = finiquitoEstimado(base({ fechaIngreso: '2026-08-01', hoy: '2026-10-15' }))!;
    expect(concepto(f, 'indemnizacion').monto).toBe(0);
    expect(concepto(f, 'aguinaldo').monto).toBe(0);
    expect(f.avisos).toEqual(expect.arrayContaining(['sin_indemnizacion', 'sin_aguinaldo']));
    // El mes arranca el 1 (ingreso anterior): 15 dias.
    expect(concepto(f, 'sueldo_mes').detalle).toContain('15 días');
  });

  it('ingreso en el mes: el sueldo del mes cuenta desde el ingreso', () => {
    const f = finiquitoEstimado(base({ fechaIngreso: '2026-10-10', hoy: '2026-10-15' }))!;
    expect(concepto(f, 'sueldo_mes').detalle).toContain('6 días');
  });

  it('el tope es el menor entre 3 sueldos y el finiquito', () => {
    const largo = finiquitoEstimado(base({}))!;
    expect(largo.total).toBeGreaterThan(18000);
    expect(largo.tope).toBe(18000);
    const corto = finiquitoEstimado(base({ fechaIngreso: '2026-03-01' }))!;
    expect(corto.total).toBeLessThan(18000);
    expect(corto.tope).toBe(corto.total);
  });

  it('el tope del préstamo es el menor entre 3 sueldos y la indemnización (2026-12-07)', () => {
    const largo = finiquitoEstimado(base({}))!;
    expect(largo.topeIndemnizacion).toBe(Math.min(18000, concepto(largo, 'indemnizacion').monto));
    const corto = finiquitoEstimado(base({ fechaIngreso: '2026-03-01' }))!;
    expect(corto.topeIndemnizacion).toBe(concepto(corto, 'indemnizacion').monto);
    expect(corto.topeIndemnizacion).toBeLessThan(corto.tope);
  });

  it('el total es la suma de los conceptos', () => {
    const f = finiquitoEstimado(base({ vacacionesPendientes: 7, vacacionesProporcional: 2 }))!;
    expect(f.total).toBe(Math.round(f.conceptos.reduce((s, c) => s + c.monto, 0) * 100) / 100);
  });

  it('sin sueldo: montos en cero y lo avisa; sin fecha de ingreso: null', () => {
    const f = finiquitoEstimado(base({ sueldo: null }))!;
    expect(f.total).toBe(0);
    expect(f.tope).toBe(0);
    expect(f.avisos).toContain('sin_sueldo');
    expect(finiquitoEstimado(base({ fechaIngreso: null }))).toBeNull();
  });
});
