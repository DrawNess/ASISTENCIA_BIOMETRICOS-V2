import { describe, expect, it } from 'vitest';
import {
  fueraDelHorario,
  horasFueraDelHorario,
  REGLAS_HORAS_EXTRA_DEFAULT as R,
  dentroDelPlazo,
  factorPago,
  horasPedibles,
  horasPonderadasErp,
  limpiarReglasHorasExtra,
  montoHorasExtra,
  redondearHoras,
  tipoDiaExtra,
  topeDelDia,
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

describe('las marcas del celular fuera del horario (ADR-107)', () => {
  const oficina = {
    laborable: true,
    feriado: false,
    permiso: false,
    asignaciones: [
      { rol: 'entrada_jornada', esperado: '08:40' },
      { rol: 'salida_descanso', esperado: '13:00' },
      { rol: 'entrada_descanso', esperado: '14:00' },
      { rol: 'salida_jornada', esperado: '18:30' },
    ],
  };

  it('antes de la entrada o despues de la salida, por mas del minimo', () => {
    expect(fueraDelHorario(oficina, ['07:30:00', '08:20:00', '12:00:00', '18:50:00', '19:10:00'], 30)).toEqual(['07:30:00', '19:10:00']);
  });

  it('el almuerzo no es fuera del horario', () => {
    expect(fueraDelHorario(oficina, ['13:30:00'], 30)).toEqual([]);
  });

  it('en un dia sin turno, feriado o con permiso, todas', () => {
    expect(fueraDelHorario({ ...oficina, laborable: false, asignaciones: [] }, ['10:00:00', '13:00:00'], 30)).toEqual(['10:00:00', '13:00:00']);
    expect(fueraDelHorario({ ...oficina, feriado: true }, ['10:00:00'], 30)).toEqual(['10:00:00']);
    expect(fueraDelHorario({ ...oficina, permiso: true }, ['10:00:00'], 30)).toEqual(['10:00:00']);
  });

  it('un turno de noche: lo de despues de las 00:00 sigue siendo del turno', () => {
    const noche = { ...oficina, asignaciones: [{ rol: 'entrada_jornada', esperado: '22:00' }, { rol: 'salida_jornada', esperado: '06:00' }] };
    expect(fueraDelHorario(noche, ['23:30:00', '05:00:00', '07:00:00', '20:00:00'], 30)).toEqual(['07:00:00', '20:00:00']);
  });
});

describe('las horas de las marcas fuera del horario (ADR-107)', () => {
  const oficina = {
    laborable: true,
    feriado: false,
    permiso: false,
    asignaciones: [
      { rol: 'entrada_jornada', esperado: '08:40' },
      { rol: 'salida_jornada', esperado: '18:30' },
    ],
  };

  it('despues de la salida: hasta la ultima marca del celular, aunque el reloj marcara la salida antes', () => {
    expect(horasFueraDelHorario(oficina, ['08:41:38', '18:54:07', '20:45:00'], ['20:45:00'], true)).toBe(2.25);
  });

  it('llegar temprano cuenta solo si las reglas lo dejan', () => {
    expect(horasFueraDelHorario(oficina, ['07:10:00', '18:30:00'], ['07:10:00'], true)).toBe(0);
    expect(horasFueraDelHorario(oficina, ['07:10:00', '18:30:00'], ['07:10:00'], false)).toBe(1.5);
  });

  it('un domingo sin turno: lo que hay entre las marcas, de a pares', () => {
    const domingo = { laborable: false, feriado: false, permiso: false, asignaciones: [] };
    expect(horasFueraDelHorario(domingo, ['10:00:00', '13:30:00'], ['10:00:00', '13:30:00'], true)).toBe(3.5);
    expect(horasFueraDelHorario(domingo, ['10:00:00', '13:30:00', '15:00:00'], ['10:00:00', '13:30:00', '15:00:00'], true)).toBe(3.5);
  });
});

describe('sabado sin tope y feriado al triple (ADR-132, desde el 28/11)', () => {
  it('el sabado desde el 28/11 no lleva tope; antes, si', () => {
    expect(horasPedibles(4.5, 'laborable', R, '2026-11-28').horas).toBe(4.5);
    expect(horasPedibles(4.5, 'laborable', R, '2026-11-21').horas).toBe(2);
    expect(horasPedibles(4.5, 'laborable', { ...R, topeAplicaSabado: true }, '2026-11-28').horas).toBe(2);
  });
  it('de lunes a viernes sigue el tope de 2 h', () => {
    expect(horasPedibles(4.5, 'laborable', R, '2026-11-30').horas).toBe(2);
    expect(topeDelDia('laborable', R, '2026-12-05')).toBe(null);
    expect(topeDelDia('laborable', R, '2026-12-04')).toBe(2);
  });
  it('el feriado trabajado va al triple desde el 28/11, aunque su recargo sea doble', () => {
    expect(factorPago('feriado', R, 2, '2026-12-25')).toBe(3);
    expect(factorPago('feriado', R, 2, '2026-11-02')).toBe(2);
    expect(factorPago('feriado', R, 4, '2026-12-25')).toBe(4);
  });
});
