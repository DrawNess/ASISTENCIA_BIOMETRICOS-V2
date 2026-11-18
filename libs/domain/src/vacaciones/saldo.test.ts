import { describe, expect, it } from 'vitest';
import {
  calcularSaldoVacaciones,
  diasDeConsumo,
  diasPorAntiguedad,
  ESCALA_BOLIVIA,
  previaSolicitud,
  sumarAnios,
} from './saldo';

const HOY = '2026-09-23';

describe('escala boliviana', () => {
  it('15 / 20 / 30 segun anios cumplidos, y 0 antes del primero', () => {
    expect(diasPorAntiguedad(0, ESCALA_BOLIVIA)).toBe(0);
    expect(diasPorAntiguedad(1, ESCALA_BOLIVIA)).toBe(15);
    expect(diasPorAntiguedad(4, ESCALA_BOLIVIA)).toBe(15);
    expect(diasPorAntiguedad(5, ESCALA_BOLIVIA)).toBe(20);
    expect(diasPorAntiguedad(9, ESCALA_BOLIVIA)).toBe(20);
    expect(diasPorAntiguedad(10, ESCALA_BOLIVIA)).toBe(30);
    expect(diasPorAntiguedad(23, ESCALA_BOLIVIA)).toBe(30);
  });
});

describe('aniversarios', () => {
  it('un 29 de febrero cae en 28 los anios no bisiestos', () => {
    expect(sumarAnios('2024-02-29', 1)).toBe('2025-02-28');
    expect(sumarAnios('2024-02-29', 4)).toBe('2028-02-29');
    expect(sumarAnios('2022-03-15', 4)).toBe('2026-03-15');
  });
});

describe('calcularSaldoVacaciones', () => {
  it('sin fecha de ingreso no hay nada que calcular', () => {
    const r = calcularSaldoVacaciones({ fechaIngreso: null, hoy: HOY, consumos: [], ajustes: [] });
    expect(r.saldo).toBe(0);
    expect(r.gestiones).toEqual([]);
    expect(r.alertas).toEqual(['sin_fecha_ingreso']);
  });

  it('el ejemplo de la propuesta: 4 gestiones, 22 tomados, saldo 38, 2 acumuladas', () => {
    const r = calcularSaldoVacaciones({
      fechaIngreso: '2022-03-15',
      hoy: HOY,
      consumos: [
        { id: 1, desde: '2025-10-06', hasta: '2025-10-14', medioDia: false, tipo: 'vacacion', diasHabiles: 7 },
        { id: 2, desde: '2026-04-13', hasta: '2026-04-17', medioDia: false, tipo: 'a_cuenta_vacacion', diasHabiles: 5 },
      ],
      ajustes: [{ id: 1, gestion: 3, dias: -10, tipo: 'tomada_previa', motivo: 'julio 2024', creado: HOY }],
    });
    expect(r.gestiones.map((g) => g.numero)).toEqual([1, 2, 3, 4]);
    expect(r.gestiones.map((g) => g.ganados)).toEqual([15, 15, 15, 15]);
    expect(r.enCurso?.numero).toBe(5);
    expect(r.enCurso?.hasta).toBe('2027-03-15');
    expect(r.ganados).toBe(60);
    expect(r.tomados).toBe(12);
    expect(r.ajustes).toBe(-10);
    expect(r.saldo).toBe(38);
    expect(r.gestionesSinTomar).toBe(2);
    expect(r.alertas).toEqual(['acumulacion']);
    expect(r.antiguedad).toEqual({ anios: 4, meses: 6 });
    // el permiso de octubre 2025 cae en la gestion 4; el de abril 2026 en la 5 (en curso)
    expect(r.gestiones[3]?.tomados).toBe(7);
    expect(r.gestiones[3]?.periodos).toBe(1);
    expect(r.enCurso?.tomados).toBe(5);
    expect(r.gestiones[2]?.ajustes).toBe(-10);
    // Reparto: los 10 asignados van a la gestion 3; los 12 de permisos llenan la 1.
    expect(r.gestiones.map((g) => [g.usados, g.quedan])).toEqual([
      [12, 3],
      [0, 15],
      [10, 5],
      [0, 15],
    ]);
    expect(r.tomadosPrevios).toBe(10);
    expect(r.ajustesAFavor).toBe(0);
    expect(r.adelanto).toBe(0);
    // la suma de "quedan" es el saldo
    expect(r.gestiones.reduce((s, g) => s + g.quedan, 0)).toBe(r.saldo);
  });

  it('el saldo inicial sin gestion es un bloque propio que se consume primero', () => {
    const r = calcularSaldoVacaciones({
      fechaIngreso: '2024-01-10',
      hoy: HOY,
      consumos: [{ id: 1, desde: '2026-02-02', hasta: '2026-02-06', medioDia: false, tipo: 'vacacion', diasHabiles: 5 }],
      ajustes: [{ id: 1, gestion: null, dias: 8, tipo: 'saldo_inicial', motivo: 'de la empresa anterior', creado: HOY }],
    });
    expect(r.inicial).toEqual({ ganados: 8, usados: 5, quedan: 3 });
    expect(r.gestiones.map((g) => [g.usados, g.quedan])).toEqual([
      [0, 15],
      [0, 15],
    ]);
    expect(r.saldo).toBe(33);
    expect(r.ajustesAFavor).toBe(8);
  });

  it('lo tomado por encima de lo ganado queda como adelanto', () => {
    const r = calcularSaldoVacaciones({
      fechaIngreso: '2025-01-10',
      hoy: HOY,
      consumos: [{ id: 1, desde: '2026-03-02', hasta: '2026-03-20', medioDia: false, tipo: 'vacacion', diasHabiles: 18 }],
      ajustes: [],
    });
    expect(r.gestiones[0]).toMatchObject({ usados: 15, quedan: 0 });
    expect(r.adelanto).toBe(3);
    expect(r.saldo).toBe(-3);
  });

  it('antes del primer aniversario: saldo 0, gestion 1 en curso, proporcional por duodecimas', () => {
    const r = calcularSaldoVacaciones({ fechaIngreso: '2026-01-10', hoy: HOY, consumos: [], ajustes: [] });
    expect(r.gestiones).toEqual([]);
    expect(r.enCurso?.numero).toBe(1);
    expect(r.enCurso?.hasta).toBe('2027-01-10');
    expect(r.saldo).toBe(0);
    expect(r.antiguedad).toEqual({ anios: 0, meses: 8 });
    // 8 meses y 13 dias de 15 dias: 15 / 12 x (8 + 13/30) = 10,54
    expect(r.proporcionalEnCurso).toBe(10.54);
    expect(r.saldoConDuodecimas).toBe(10.54);
    expect(r.alertas).toEqual(['primer_anio']);
  });

  it('cruza la escala: la gestion que cierra al cumplir 5 anios ya da 20', () => {
    const r = calcularSaldoVacaciones({ fechaIngreso: '2021-07-01', hoy: HOY, consumos: [], ajustes: [] });
    expect(r.gestiones.map((g) => g.ganados)).toEqual([15, 15, 15, 15, 20]);
    expect(r.ganados).toBe(80);
    expect(r.enCurso?.ganados).toBe(20);
  });

  it('10 anios: 30 dias, y el saldo negativo es un adelanto', () => {
    const r = calcularSaldoVacaciones({
      fechaIngreso: '2016-05-02',
      hoy: HOY,
      consumos: [],
      ajustes: [{ id: 1, gestion: null, dias: -200, tipo: 'tomada_previa', motivo: 'historico', creado: HOY }],
    });
    expect(r.gestiones.length).toBe(10);
    expect(r.gestiones[9]?.ganados).toBe(30);
    expect(r.ganados).toBe(15 * 4 + 20 * 5 + 30);
    expect(r.saldo).toBe(r.ganados - 200);
    expect(r.alertas).toContain('saldo_negativo');
  });

  it('el medio dia descuenta 0,5 y cuenta para el tope de medias jornadas', () => {
    const r = calcularSaldoVacaciones({
      fechaIngreso: '2020-01-01',
      hoy: HOY,
      consumos: [
        { id: 1, desde: '2026-02-03', hasta: '2026-02-03', medioDia: true, tipo: 'vacacion', diasHabiles: 1 },
        { id: 2, desde: '2026-02-10', hasta: '2026-02-11', medioDia: true, tipo: 'vacacion', diasHabiles: 2 },
      ],
      ajustes: [],
    });
    // el segundo es de 2 dias: el medio dia no aplica
    expect(r.tomados).toBe(2.5);
    expect(r.enCurso?.diasMediaJornada).toBe(0.5);
    expect(r.enCurso?.periodos).toBe(2);
  });

  it('feriados y descansos no consumen: el rango llega ya traducido a dias habiles', () => {
    const r = calcularSaldoVacaciones({
      fechaIngreso: '2020-01-01',
      hoy: HOY,
      consumos: [
        // 5 al 16 de octubre: 12 dias de calendario, 10 habiles
        { id: 1, desde: '2026-10-05', hasta: '2026-10-16', medioDia: false, tipo: 'vacacion', diasHabiles: 10 },
      ],
      ajustes: [],
    });
    expect(r.tomados).toBe(10);
  });
});

describe('previaSolicitud', () => {
  const base = calcularSaldoVacaciones({
    fechaIngreso: '2022-03-15',
    hoy: HOY,
    consumos: [
      { id: 1, desde: '2026-04-13', hasta: '2026-04-17', medioDia: false, tipo: 'a_cuenta_vacacion', diasHabiles: 5 },
    ],
    ajustes: [],
  });

  it('cuenta dias habiles, saldo resultante y numero de periodo', () => {
    const p = previaSolicitud(base, { desde: '2026-10-05', medioDia: false, diasHabiles: 10 }, { permitirAdelanto: false });
    expect(p.dias).toBe(10);
    expect(p.saldoActual).toBe(55);
    expect(p.saldoDespues).toBe(45);
    expect(p.periodo).toBe(2);
    expect(p.bloqueos).toEqual([]);
    expect(p.avisos).toEqual([]);
  });

  it('sin adelanto, pedir mas de lo que hay bloquea; con adelanto, avisa', () => {
    const sinBloqueo = previaSolicitud(base, { desde: '2026-10-05', medioDia: false, diasHabiles: 60 }, { permitirAdelanto: true });
    expect(sinBloqueo.bloqueos).toEqual([]);
    expect(sinBloqueo.avisos[0]).toContain('tienes 55: 5 serían prestados o anticipo');
    const conBloqueo = previaSolicitud(base, { desde: '2026-10-05', medioDia: false, diasHabiles: 60 }, { permitirAdelanto: false });
    expect(conBloqueo.bloqueos.length).toBe(1);
  });

  it('lo pedido sin aprobar cuenta para el saldo (ADR-063)', () => {
    const p = previaSolicitud(base, { desde: '2026-10-05', medioDia: false, diasHabiles: 10 }, { permitirAdelanto: false, enTramite: 50 });
    expect(p.enTramite).toBe(50);
    expect(p.saldoDespues).toBe(-5);
    expect(p.bloqueos[0]).toContain('ya pediste 50');
  });

  it('las vacaciones se piden con anticipacion: antes del primer dia, bloquea (ADR-063)', () => {
    const primerDia = { fecha: '2026-10-14', diasHabiles: 3 };
    const antes = previaSolicitud(base, { desde: '2026-10-13', medioDia: false, diasHabiles: 2 }, { permitirAdelanto: true, primerDia });
    expect(antes.bloqueos[0]).toBe('Las vacaciones se piden con 3 días hábiles de anticipación: lo más pronto es el mie 14/10. Si es urgente, pídela como excepción.');
    const justo = previaSolicitud(base, { desde: '2026-10-14', medioDia: false, diasHabiles: 2 }, { permitirAdelanto: true, primerDia });
    expect(justo.bloqueos).toEqual([]);
  });

  it('una semana corrida; con menos, solo como excepcion, que no frena y avisa (2026-11-18)', () => {
    const primerDia = { fecha: '2026-10-19', diasHabiles: 7, corridos: true };
    const sin = previaSolicitud(base, { desde: '2026-10-15', medioDia: false, diasHabiles: 2 }, { permitirAdelanto: true, primerDia });
    expect(sin.bloqueos[0]).toBe('Las vacaciones se piden con 7 días de anticipación: lo más pronto es el lun 19/10. Si es urgente, pídela como excepción.');
    const con = previaSolicitud(base, { desde: '2026-10-15', medioDia: false, diasHabiles: 2 }, { permitirAdelanto: true, primerDia, excepcion: true });
    expect(con.bloqueos).toEqual([]);
    expect(con.avisos).toContain('Pedida como excepción, con menos de 7 días de anticipación: la decide su jefe o RR.HH.');
  });

  it('el cuarto periodo de la gestion avisa; el rango sin dias habiles bloquea', () => {
    const tres = calcularSaldoVacaciones({
      fechaIngreso: '2022-03-15',
      hoy: HOY,
      consumos: [1, 2, 3].map((i) => ({
        id: i,
        desde: `2026-0${3 + i}-10`,
        hasta: `2026-0${3 + i}-10`,
        medioDia: false,
        tipo: 'vacacion' as const,
        diasHabiles: 1,
      })),
      ajustes: [],
    });
    const p = previaSolicitud(tres, { desde: '2026-10-05', medioDia: false, diasHabiles: 2 }, { permitirAdelanto: false });
    expect(p.periodo).toBe(4);
    expect(p.avisos[0]).toContain('período 4');
    const vacio = previaSolicitud(tres, { desde: '2026-10-04', medioDia: false, diasHabiles: 0 }, { permitirAdelanto: false });
    expect(vacio.bloqueos[0]).toContain('ningun dia habil');
  });

  it('sin fecha de ingreso, la solicitud de vacacion se frena con un mensaje claro', () => {
    const sin = calcularSaldoVacaciones({ fechaIngreso: null, hoy: HOY, consumos: [], ajustes: [] });
    const p = previaSolicitud(sin, { desde: '2026-10-05', medioDia: false, diasHabiles: 3 }, { permitirAdelanto: true });
    expect(p.bloqueos[0]).toContain('fecha de ingreso');
  });
});

describe('total dias, lo prestado y las duodecimas van por separado (ADR-106)', () => {
  const cuatroDias = {
    id: 1,
    desde: '2025-11-03',
    hasta: '2025-11-06',
    medioDia: false,
    tipo: 'vacacion' as const,
    diasHabiles: 4,
  };

  it('primer anio con dias tomados: nada activo, lo tomado es prestado y las duodecimas aparte', () => {
    const r = calcularSaldoVacaciones({ fechaIngreso: '2025-03-03', hoy: '2026-01-03', consumos: [cuatroDias], ajustes: [] });
    expect(r.enCurso?.numero).toBe(1);
    expect(r.totalDias).toBe(0);
    expect(r.adelanto).toBe(4);
    expect(r.saldo).toBe(-4);
    // 10 meses de 15 dias: 15 / 12 x 10 = 12,5
    expect(r.proporcionalEnCurso).toBe(12.5);
    expect(r.saldoConDuodecimas).toBe(8.5);
  });

  it('segundo anio: los 15 del primero estan activos y las duodecimas del segundo no', () => {
    const r = calcularSaldoVacaciones({ fechaIngreso: '2025-03-03', hoy: '2026-09-03', consumos: [], ajustes: [] });
    expect(r.enCurso?.numero).toBe(2);
    expect(r.totalDias).toBe(15);
    expect(r.adelanto).toBe(0);
    // 6 meses de 15 dias: 15 / 12 x 6 = 7,5
    expect(r.proporcionalEnCurso).toBe(7.5);
    expect(r.saldoConDuodecimas).toBe(22.5);
  });

  it('al cumplir el anio, lo prestado se descuenta de lo que se activa', () => {
    const antes = calcularSaldoVacaciones({ fechaIngreso: '2025-03-03', hoy: '2026-03-02', consumos: [cuatroDias], ajustes: [] });
    const despues = calcularSaldoVacaciones({ fechaIngreso: '2025-03-03', hoy: '2026-03-03', consumos: [cuatroDias], ajustes: [] });
    expect(antes).toMatchObject({ totalDias: 0, adelanto: 4 });
    expect(despues).toMatchObject({ totalDias: 11, adelanto: 0 });
  });

  it('sin fecha de ingreso no hay nada activo', () => {
    const r = calcularSaldoVacaciones({ fechaIngreso: null, hoy: HOY, consumos: [], ajustes: [] });
    expect(r.totalDias).toBe(0);
  });

  it('el ejemplo que el usuario aprobo en el ERP: 2 anios, 30 dias activos', () => {
    const tomo = (dias: number) =>
      calcularSaldoVacaciones({
        fechaIngreso: '2024-03-04',
        hoy: '2026-09-07',
        consumos: [{ id: 1, desde: '2025-04-07', hasta: '2025-05-30', medioDia: false, tipo: 'vacacion', diasHabiles: dias }],
        ajustes: [],
      });
    expect(tomo(20)).toMatchObject({ ganados: 30, totalDias: 10, adelanto: 0, saldo: 10 });
    expect(tomo(32)).toMatchObject({ ganados: 30, totalDias: 0, adelanto: 2, saldo: -2 });
  });
});

describe('diasDeConsumo con asuetos (ADR-123)', () => {
  it('un medio dia que cae en un dia que ya no es habil no gasta nada', () => {
    expect(diasDeConsumo({ medioDia: true, diasHabiles: 0 })).toBe(0);
    expect(diasDeConsumo({ medioDia: true, diasHabiles: 1 })).toBe(0.5);
    expect(diasDeConsumo({ medioDia: false, diasHabiles: 0 })).toBe(0);
  });
});
