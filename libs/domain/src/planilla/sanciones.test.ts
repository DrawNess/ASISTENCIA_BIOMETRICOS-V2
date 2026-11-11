import { describe, expect, it } from 'vitest';
import { montoPorDias, montoPorValorDia, propuestaSanciones, sancionPorAtrasos, sancionesDelMes, type DiaParaSancion } from './sanciones';

const dia = (fecha: string, x: Partial<DiaParaSancion> = {}): DiaParaSancion => ({
  fecha,
  laborable: true,
  feriado: false,
  justificado: false,
  nMarcas: 4,
  retrasoMin: 0,
  tardeMin: 0,
  ...x,
});
/** Llega `tarde` minutos despues de la hora fijada, con 5 de tolerancia (como el motor). */
const tarde = (fecha: string, min: number) => dia(fecha, { tardeMin: min, retrasoMin: Math.max(0, min - 5) });

describe('sancionPorAtrasos (artículo 45, I)', () => {
  it('la escala en días de remuneración', () => {
    expect([0, 1, 30, 31, 45, 46, 60, 61, 90, 91, 120, 121, 500].map((m) => sancionPorAtrasos(m))).toEqual([
      0, 0, 0, 0.5, 0.5, 1, 1, 2, 2, 3, 3, 4, 4,
    ]);
  });
});

describe('sancionesDelMes', () => {
  it('los minutos después de los 5 de tolerancia se acumulan en el mes', () => {
    // 12, 20 y 25 minutos tarde: 7 + 15 + 20 = 42 minutos -> medio día
    const s = sancionesDelMes([tarde('2026-10-01', 12), tarde('2026-10-02', 20), tarde('2026-10-03', 25), dia('2026-10-05')]);
    expect(s).toMatchObject({ minutosAtraso: 42, diasConAtraso: 3, sancionAtrasos: 0.5, totalDias: 0.5 });
  });

  it('más de 30 minutos tarde es medio día de inasistencia, y esos minutos no suman como atraso', () => {
    const s = sancionesDelMes([tarde('2026-10-01', 40), tarde('2026-10-02', 20)]);
    expect(s).toMatchObject({ minutosAtraso: 15, sancionAtrasos: 0, inasistenciasMedioDia: 1, sancionInasistencias: 1, totalDias: 1 });
    expect(s.dias[0]).toEqual({ fecha: '2026-10-01', tipo: 'inasistencia_medio', minutos: 40 });
    // Justo 30 minutos todavía es atraso (25 después de la tolerancia)
    expect(sancionesDelMes([tarde('2026-10-01', 30)])).toMatchObject({ minutosAtraso: 25, inasistenciasMedioDia: 0 });
  });

  it('no ir en todo el día es un día de inasistencia: 2 días de sanción (incluye el día no trabajado)', () => {
    const s = sancionesDelMes([dia('2026-10-01', { nMarcas: 0, tardeMin: null })]);
    expect(s).toMatchObject({ inasistenciasDia: 1, sancionInasistencias: 2, totalDias: 2 });
  });

  it('un permiso aprobado lo justifica; descansos y feriados no cuentan', () => {
    const s = sancionesDelMes([
      dia('2026-10-01', { nMarcas: 0, tardeMin: null, justificado: true }),
      tarde('2026-10-02', 50),
      dia('2026-10-04', { laborable: false, nMarcas: 0, tardeMin: null }),
      dia('2026-10-05', { feriado: true, nMarcas: 0, tardeMin: null }),
    ]);
    expect(s).toMatchObject({ inasistenciasDia: 0, inasistenciasMedioDia: 1, totalDias: 1 });
    expect(sancionesDelMes([{ ...tarde('2026-10-02', 50), justificado: true }]).totalDias).toBe(0);
  });

  it('con medio día de permiso, no venir la otra mitad es medio día de inasistencia (ADR-096)', () => {
    const s = sancionesDelMes([dia('2026-10-01', { nMarcas: 0, tardeMin: null, medioDiaConPermiso: true })]);
    expect(s).toMatchObject({ inasistenciasDia: 0, inasistenciasMedioDia: 1, sancionInasistencias: 1 });
    // Si vino la otra mitad, cuenta como cualquier día (el motor ya movió la hora de ingreso)
    expect(sancionesDelMes([tarde('2026-10-01', 3)].map((d) => ({ ...d, medioDiaConPermiso: true }))).totalDias).toBe(0);
  });

  it('sin la marca de entrada pero con otras marcas, va para revisar (puede ser un olvido)', () => {
    const s = sancionesDelMes([dia('2026-10-01', { nMarcas: 2, tardeMin: null })]);
    expect(s).toMatchObject({ paraRevisar: 1, totalDias: 0 });
  });

  it('si nadie de la sucursal marcó ese día, no es falta: va para revisar (puede ser el equipo)', () => {
    const s = sancionesDelMes([dia('2026-10-01', { nMarcas: 0, tardeMin: null, sinDatosDelEquipo: true }), tarde('2026-10-02', 12)]);
    expect(s).toMatchObject({ inasistenciasDia: 0, paraRevisar: 1, totalDias: 0, minutosAtraso: 7 });
    expect(s.dias[0]).toEqual({ fecha: '2026-10-01', tipo: 'sin_datos' });
  });

  it('atrasos e inasistencias se suman', () => {
    const s = sancionesDelMes([
      tarde('2026-10-01', 40), // medio día de inasistencia
      tarde('2026-10-02', 35), // medio día de inasistencia
      dia('2026-10-03', { nMarcas: 0, tardeMin: null }), // un día
      tarde('2026-10-05', 20), // 15 de atraso
      tarde('2026-10-06', 25), // 20
      tarde('2026-10-07', 22), // 17 -> 52 minutos: 1 día
    ]);
    expect(s).toMatchObject({
      minutosAtraso: 52,
      sancionAtrasos: 1,
      inasistenciasMedioDia: 2,
      inasistenciasDia: 1,
      sancionInasistencias: 4,
      totalDias: 5,
    });
  });
});

describe('montoPorDias', () => {
  it('días × sueldo ÷ 30, al centavo', () => {
    expect(montoPorDias(0.5, 4500)).toBe(75);
    expect(montoPorDias(2, 3700)).toBe(246.67);
    expect(montoPorDias(0, 3700)).toBe(0);
  });

  it('redondea solo al final, como el ERP (ADR-111)', () => {
    expect(montoPorDias(2, 2750)).toBe(183.33);
    // 2.775,15 / 30 = 92,505: el medio centavo va para arriba
    expect(montoPorDias(1, 2775.15)).toBe(92.51);
    expect(montoPorDias(0.5, 2775.15)).toBe(46.25);
  });
});

describe('montoPorValorDia', () => {
  it('días × valor del día de la boleta, al centavo', () => {
    expect(montoPorValorDia(2, 123.33)).toBe(246.66);
    expect(montoPorValorDia(1.5, 150)).toBe(225);
    expect(montoPorValorDia(0, 123.33)).toBe(0);
  });

  it('el medio centavo va para arriba, como en el ERP', () => {
    expect(montoPorValorDia(0.5, 100.01)).toBe(50.01);
    expect(montoPorValorDia(0.5, 246.67)).toBe(123.34);
    expect(montoPorValorDia(3.5, 41.15)).toBe(144.03);
  });
});

describe('propuestaSanciones (ADR-112)', () => {
  const dia = (fecha: string, x: Partial<DiaParaSancion>): DiaParaSancion => ({
    fecha,
    laborable: true,
    feriado: false,
    justificado: false,
    nMarcas: 4,
    retrasoMin: 0,
    tardeMin: 0,
    ...x,
  });
  const s = sancionesDelMes([
    dia('2026-11-03', { retrasoMin: 50, tardeMin: 25 }),
    dia('2026-11-04', { tardeMin: 40 }),
    dia('2026-11-05', { nMarcas: 0, tardeMin: null }),
    dia('2026-11-06', { nMarcas: 0, tardeMin: null, medioDiaConPermiso: true }),
  ]);

  it('manda los dias, los minutos y el detalle por dia', () => {
    expect(propuestaSanciones(s, { atrasos: s.sancionAtrasos, inasistencias: s.sancionInasistencias }, null)).toEqual({
      late_days: 1,
      late_minutes: 50,
      absence_days: 4,
      lines: {
        late: [{ date: '2026-11-03', minutes: 50 }],
        absences: [
          { date: '2026-11-04', days: 1, kind: 'Más de 30 minutos tarde', minutes: 40 },
          { date: '2026-11-05', days: 2, kind: 'Falta injustificada' },
          { date: '2026-11-06', days: 1, kind: 'Media jornada sin marcas' },
        ],
      },
    });
  });

  it('con el ajuste de RR.HH.: los dias finales y la diferencia con su motivo', () => {
    const p = propuestaSanciones(s, { atrasos: 0.5, inasistencias: 4 }, '  Llegó tarde por el bloqueo ');
    expect(p.late_days).toBe(0.5);
    expect(p.adjustment).toEqual({ days: -0.5, reason: 'Llegó tarde por el bloqueo' });
  });
});
