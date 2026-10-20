import { describe, expect, it } from 'vitest';
import {
  REGLAS_HORAS_EXTRA_DEFAULT as R,
  dentroDelPlazo,
  factorPago,
  horasPedibles,
  horasPonderadasErp,
  limpiarReglasHorasExtra,
  montoHorasExtra,
  redondearHoras,
  tipoDiaExtra,
  valorHora,
} from './horas-extra';

/** Las reglas con redondeo a cuartos de hora (de fabrica va minuto a minuto desde 2026-10-20). */
const R15 = { ...R, redondeoMin: 15 };

describe('horas extra: que se puede pedir de un dia', () => {
  it('redondea hacia abajo a cuartos de hora y corta en el tope de 2 h (art. 50)', () => {
    expect(horasPedibles(1.4, 'laborable', R15)).toEqual({ horas: 1.25, motivo: null });
    expect(horasPedibles(2.9, 'laborable', R15)).toEqual({ horas: 2, motivo: null });
  });
  it('menos de 30 minutos no cuenta', () => {
    expect(horasPedibles(0.4, 'laborable', R).horas).toBe(0);
    expect(horasPedibles(0.4, 'laborable', R).motivo).toContain('30 minutos');
    expect(horasPedibles(0, 'laborable', R).horas).toBe(0);
  });
  it('en feriado y descanso el tope no corta, salvo que la regla lo pida', () => {
    expect(horasPedibles(4.5, 'feriado', R).horas).toBe(4.5);
    expect(horasPedibles(4.5, 'descanso', R).horas).toBe(4.5);
    expect(horasPedibles(4.5, 'feriado', { ...R, topeAplicaFestivos: true }).horas).toBe(2);
  });
  it('sin redondeo ni tope va minuto a minuto', () => {
    expect(horasPedibles(2.9, 'laborable', { ...R, redondeoMin: 0, topeDiaHoras: 0 }).horas).toBe(2.9);
  });
});

describe('horas extra: cuanto se paga', () => {
  it('valor hora = sueldo / 30 / 8, y la extra al doble (art. 55)', () => {
    expect(valorHora(2400, R)).toBe(10);
    expect(factorPago('laborable', R)).toBe(2);
    expect(montoHorasExtra(2400, 1.5, factorPago('laborable', R), R)).toBe(30);
  });
  it('domingo al triple de fabrica (como el acta), el feriado usa su propio recargo', () => {
    expect(factorPago('descanso', R)).toBe(3);
    expect(factorPago('descanso', { ...R, recargoDescanso: 100 })).toBe(2);
    expect(factorPago('feriado', R, 2)).toBe(2);
    expect(factorPago('feriado', R, 3)).toBe(3);
    // Un feriado sin recargo propio paga como el descanso (al triple de fabrica)
    expect(factorPago('feriado', R, null)).toBe(3);
    expect(factorPago('feriado', { ...R, recargoDescanso: 100 }, null)).toBe(2);
  });
  it('para el ERP, que multiplica por 2, las horas van ponderadas', () => {
    expect(horasPonderadasErp(4, 2)).toBe(4);
    expect(horasPonderadasErp(4, 3)).toBe(6);
    expect(horasPonderadasErp(1.5, 2)).toBe(1.5);
  });
  it('tipo del dia: el feriado manda', () => {
    expect(tipoDiaExtra({ laborable: true, feriado: false })).toBe('laborable');
    expect(tipoDiaExtra({ laborable: false, feriado: false })).toBe('descanso');
    expect(tipoDiaExtra({ laborable: true, feriado: true })).toBe('feriado');
  });
});

describe('horas extra: plazo y reglas', () => {
  it('se pide despues del dia y dentro del plazo', () => {
    expect(dentroDelPlazo('2026-10-07', '2026-10-13', R).ok).toBe(true);
    expect(dentroDelPlazo('2026-10-14', '2026-10-13', R).ok).toBe(false);
    expect(dentroDelPlazo('2026-09-01', '2026-10-13', R).ok).toBe(false);
    expect(dentroDelPlazo('2026-09-01', '2026-10-13', { ...R, plazoDias: 0 }).ok).toBe(true);
  });
  it('redondearHoras deja lo pedido en el paso de las reglas', () => {
    expect(redondearHoras(1.9, R15)).toBe(1.75);
    expect(redondearHoras(1.9, { ...R, redondeoMin: 0 })).toBe(1.9);
  });
  it('limpiarReglasHorasExtra completa con lo de fabrica y respeta rangos', () => {
    expect(limpiarReglasHorasExtra(null)).toEqual(R);
    expect(limpiarReglasHorasExtra({ topeDiaHoras: 99, minimoMin: -5 })).toMatchObject({ topeDiaHoras: 16, minimoMin: 0, diasMes: 30 });
  });
});
