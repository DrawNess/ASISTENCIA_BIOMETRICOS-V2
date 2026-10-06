import { describe, expect, it } from 'vitest';
import { finiquitoEstimado } from '../finiquito/finiquito';
import { cuotaDelMes, dentroDelLimite, deudaAdelantos, limiteAdelanto, planDeCuotas, sueldoBase, type EntradaLimite } from './adelantos';

const base = (x: Partial<EntradaLimite>): EntradaLimite => ({
  fechaIngreso: '2024-01-15',
  hoy: '2026-10-03',
  sueldo: 5000,
  tope: 15000,
  debe: 0,
  enTramite: 0,
  ...x,
});

describe('sueldoBase', () => {
  it('con 3 boletas o más: el promedio de las 3 últimas', () => {
    expect(sueldoBase([5200, 5000, 4900, 1000], 6000)).toEqual({ sueldo: 5033.33, base: 'boletas' });
  });

  it('con menos de 3 boletas: el sueldo actual', () => {
    expect(sueldoBase([5200, 5000], 6000)).toEqual({ sueldo: 6000, base: 'actual' });
    expect(sueldoBase([], null)).toEqual({ sueldo: null, base: 'actual' });
  });

  it('una boleta en cero no cuenta', () => {
    expect(sueldoBase([5000, 0, 5000], 6000)).toEqual({ sueldo: 6000, base: 'actual' });
  });
});

describe('deudaAdelantos', () => {
  it('debe lo aprobado o pagado sin descontar; lo pedido va aparte', () => {
    const r = deudaAdelantos([
      { estado: 'aprobado', monto: 1000, devuelto: 0 },
      { estado: 'pagado', monto: 2000, devuelto: 500 },
      { estado: 'solicitado', monto: 700, devuelto: 0 },
      { estado: 'descontado', monto: 3000, devuelto: 3000 },
      { estado: 'rechazado', monto: 9000, devuelto: 0 },
      { estado: 'cancelado', monto: 9000, devuelto: 0 },
      { estado: 'anulado', monto: 9000, devuelto: 0 },
    ]);
    expect(r).toEqual({ debe: 2500, enTramite: 700 });
  });
});

describe('limiteAdelanto', () => {
  it('disponible = tope − lo que debe − lo que está en trámite', () => {
    const l = limiteAdelanto(base({ debe: 4000, enTramite: 1000 }));
    expect(l).toMatchObject({ puede: true, disponible: 10000, motivo: null });
    expect(dentroDelLimite(10000, l)).toBe(true);
    expect(dentroDelLimite(10000.01, l)).toBe(false);
    expect(dentroDelLimite(0, l)).toBe(false);
  });

  it('antes de los 90 días no puede, y dice desde cuándo', () => {
    const l = limiteAdelanto(base({ fechaIngreso: '2026-08-01' }));
    expect(l).toMatchObject({ puede: false, motivo: 'antiguedad', desde: '2026-10-30', disponible: 0 });
    expect(limiteAdelanto(base({ fechaIngreso: '2026-07-05' })).puede).toBe(true); // justo 90 días
  });

  it('sin fecha de ingreso o sin sueldo no puede', () => {
    expect(limiteAdelanto(base({ fechaIngreso: null })).motivo).toBe('sin_ingreso');
    expect(limiteAdelanto(base({ sueldo: 0, tope: 0 })).motivo).toBe('sin_sueldo');
  });

  it('en el tope no puede pedir más', () => {
    const l = limiteAdelanto(base({ debe: 15000 }));
    expect(l).toMatchObject({ puede: false, motivo: 'sin_saldo', disponible: 0 });
  });

  it('con el finiquito: alguien con poco tiempo tiene un tope chico', () => {
    // 4 meses de trabajo: el finiquito no llega a 3 sueldos.
    const f = finiquitoEstimado({
      fechaIngreso: '2026-06-01',
      hoy: '2026-10-03',
      sueldo: 4000,
      aportesTrabajador: 12.71,
      vacacionesPendientes: 0,
      vacacionesProporcional: 0,
    })!;
    const l = limiteAdelanto(base({ fechaIngreso: '2026-06-01', sueldo: 4000, tope: f.tope }));
    expect(f.tope).toBeLessThan(3 * 4000);
    expect(l.disponible).toBe(f.tope);
  });
});

describe('finiquito con el sueldo promedio', () => {
  it('avisa si usa el promedio de las boletas o el sueldo actual', () => {
    const e = {
      fechaIngreso: '2024-01-15',
      hoy: '2026-10-03',
      sueldo: 5000,
      aportesTrabajador: 12.71,
      vacacionesPendientes: 0,
      vacacionesProporcional: 0,
    };
    expect(finiquitoEstimado({ ...e, baseSueldo: 'boletas' })!.avisos).toContain('sueldo_promedio');
    expect(finiquitoEstimado(e)!.avisos).toContain('sueldo_actual');
  });
});

describe('préstamos en cuotas (ADR-062)', () => {
  it('cuotas iguales al centavo; la última se lleva el redondeo', () => {
    expect(planDeCuotas(3000, 6)).toEqual({ cuota: 500, ultima: 500 });
    expect(planDeCuotas(1000, 3)).toEqual({ cuota: 333.33, ultima: 333.34 });
  });

  it('cada mes la cuota que toca, hasta terminar', () => {
    const base = { monto: 1000, cuotas: 3, devuelto: 0 };
    expect(cuotaDelMes({ ...base, programado: 0, meses: 0 })).toEqual({ monto: 333.33, numero: 1 });
    expect(cuotaDelMes({ ...base, programado: 333.33, meses: 1 })).toEqual({ monto: 333.33, numero: 2 });
    expect(cuotaDelMes({ ...base, programado: 666.66, meses: 2 })).toEqual({ monto: 333.34, numero: 3 });
    expect(cuotaDelMes({ ...base, programado: 1000, meses: 3 }).monto).toBe(0);
  });

  it('un adelanto de una cuota se descuenta entero', () => {
    expect(cuotaDelMes({ monto: 800, cuotas: 1, programado: 0, meses: 0, devuelto: 0 })).toEqual({ monto: 800, numero: 1 });
  });

  it('si devolvió por su cuenta, se descuenta solo lo que falta', () => {
    // 3000 en 6: ya pagó 2800 en caja; queda 200, menos que la cuota
    expect(cuotaDelMes({ monto: 3000, cuotas: 6, programado: 1000, meses: 2, devuelto: 2800 }).monto).toBe(200);
  });
});
