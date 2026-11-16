import { describe, expect, it } from 'vitest';
import { calcularDia, eventosDeBloques, eventosDeSlots, resumirPeriodo } from './index';
import type { ReglasDia } from './tipos';

const REGLAS: ReglasDia = {
  toleranciaEntradaMin: 5,
  toleranciaAlmuerzoMin: 0,
  ventanaEntradaMin: 180,
  ventanaAlmuerzoMin: 90,
  ventanaSalidaMin: 180,
};

const SLOTS_V1 = {
  entrada: '08:40',
  salidaAlmuerzo: '13:00',
  entradaAlmuerzo: '14:00',
  salida: '18:30',
  laborable: true,
};

describe('turno nocturno (doc 04 § 9)', () => {
  it('22:00-06:00: la salida del dia siguiente pertenece a la misma jornada', () => {
    const eventos = eventosDeBloques([{ inicio: '22:00', fin: '06:00' }], REGLAS);
    const dia = calcularDia({
      eventos,
      laborable: true,
      feriado: false,
      marcas: [{ hora: '21:55:00' }, { hora: '06:03:00', diaOffset: 1 }],
      reglas: REGLAS,
    });
    expect(dia.retrasoMin).toBe(0);
    expect(dia.horasTrabajadas).toBeCloseTo(8.13, 2);
    expect(dia.revisar).toBe(false);
  });

  it('nocturno sin salida: 0 horas + REVISAR no (hay entrada), faltante no medible', () => {
    const eventos = eventosDeBloques([{ inicio: '22:00', fin: '06:00' }], REGLAS);
    const dia = calcularDia({
      eventos,
      laborable: true,
      feriado: false,
      marcas: [{ hora: '22:01:00' }],
      reglas: REGLAS,
    });
    expect(dia.horasTrabajadas).toBe(0);
    expect(dia.revisar).toBe(false);
  });
});

describe('doble turno (N bloques)', () => {
  it('dos bloques con descanso: 8 eventos para 2 bloques... 4 eventos y horas correctas', () => {
    const eventos = eventosDeBloques(
      [
        { inicio: '06:00', fin: '10:00' },
        { inicio: '18:00', fin: '22:00' },
      ],
      REGLAS,
    );
    expect(eventos).toHaveLength(4);
    const dia = calcularDia({
      eventos,
      laborable: true,
      feriado: false,
      marcas: [
        { hora: '05:58:00' },
        { hora: '10:02:00' },
        { hora: '17:55:00' },
        { hora: '22:05:00' },
      ],
      reglas: REGLAS,
    });
    // bruto 22:05-05:58 = 16.1167h, descanso marcado 17:55-10:02 = 7.8833h
    expect(dia.horasTrabajadas).toBeCloseTo(8.23, 2);
  });
});

describe('pista de status (mejora V2, doc 04 § 3)', () => {
  it('marca unica ambigua: sin status va al mas cercano; con status=0 se inclina a entrada', () => {
    // 13:25 esta mas cerca de salida_almuerzo (13:00, diff 25) que de
    // entrada_almuerzo (14:00, diff 35)
    const sinStatus = calcularDia({
      eventos: eventosDeSlots(SLOTS_V1, REGLAS),
      laborable: true,
      feriado: false,
      marcas: [{ hora: '13:25:00' }],
      reglas: REGLAS,
    });
    expect(sinStatus.eventos.find((e) => e.rol === 'salida_descanso')?.marcaHora).toBe('13:25:00');

    const conStatus = calcularDia({
      eventos: eventosDeSlots(SLOTS_V1, REGLAS),
      laborable: true,
      feriado: false,
      marcas: [{ hora: '13:25:00', status: 0 }],
      reglas: { ...REGLAS, usarStatus: true },
    });
    expect(conStatus.eventos.find((e) => e.rol === 'entrada_descanso')?.marcaHora).toBe('13:25:00');
  });

  it('el status nunca descarta: si solo un evento tiene ventana, va ahi aunque el status no coincida', () => {
    const dia = calcularDia({
      eventos: eventosDeSlots(
        {
          entrada: '08:40',
          salidaAlmuerzo: null,
          entradaAlmuerzo: null,
          salida: '18:30',
          laborable: true,
        },
        REGLAS,
      ),
      laborable: true,
      feriado: false,
      marcas: [{ hora: '08:45:00', status: 1 }],
      reglas: { ...REGLAS, usarStatus: true },
    });
    expect(dia.eventos.find((e) => e.rol === 'entrada_jornada')?.marcaHora).toBe('08:45:00');
  });
});

describe('permiso aprobado (V2)', () => {
  it('dia con permiso: no laborable, sin infracciones, no cuenta falta', () => {
    const dia = calcularDia({
      eventos: eventosDeSlots(SLOTS_V1, REGLAS),
      laborable: true,
      feriado: false,
      permiso: true,
      marcas: [],
      reglas: REGLAS,
    });
    expect(dia.laborable).toBe(false);
    expect(dia.retrasoMin).toBe(0);
  });
});

describe('feriado trabajado con recargo (doc 04 § 9)', () => {
  it('feriado worked 4h con recargo 2: extras festivos 4h, ponderadas 8h', () => {
    const dia = calcularDia({
      // turno corrido de un bloque 08:00-12:00
      eventos: eventosDeBloques([{ inicio: '08:00', fin: '12:00' }], REGLAS),
      laborable: true, // el horario del dia es laborable, pero...
      feriado: true, // ...el feriado lo vuelve no laborable
      recargo: 2,
      marcas: [{ hora: '08:00:00' }, { hora: '12:00:00' }],
      reglas: REGLAS,
    });
    expect(dia.laborable).toBe(false);
    expect(dia.horasTrabajadas).toBeCloseTo(4, 2);
    expect(dia.extrasHoras).toBeCloseTo(4, 2);
    expect(dia.recargo).toBe(2);

    const resumen = resumirPeriodo([dia]);
    expect(resumen.extrasFestivos).toBeCloseTo(4, 2);
    expect(resumen.extrasFestivosPonderados).toBeCloseTo(8, 2);
    expect(resumen.faltas).toBe(0);
  });
});

describe('marcas huerfanas', () => {
  it('una marca fuera de toda ventana se lista, no se pierde en silencio', () => {
    const dia = calcularDia({
      eventos: eventosDeSlots(SLOTS_V1, REGLAS),
      laborable: true,
      feriado: false,
      marcas: [{ hora: '08:41:00' }, { hora: '03:00:00' }],
      reglas: REGLAS,
    });
    expect(dia.huerfanas).toEqual(['03:00:00']);
  });
});

describe('la primera marca cuenta como entrada (motor v3)', () => {
  const V3: ReglasDia = { ...REGLAS, primeraMarcaEsEntrada: true };
  const SATELITE = [
    { inicio: '09:10', fin: '13:00' },
    { inicio: '13:30', fin: '18:30' },
  ];
  const dia = (bloques: typeof SATELITE, horas: string[], reglas: ReglasDia) =>
    calcularDia({
      eventos: eventosDeBloques(bloques, reglas),
      laborable: true,
      feriado: false,
      marcas: horas.map((hora) => ({ hora })),
      reglas,
    });
  const marcaDe = (d: ReturnType<typeof dia>, rol: string) => d.eventos.find((e) => e.rol === rol)?.marcaHora ?? null;

  it('sin la regla, quien llega 11:46 queda sin entrada y con 0 de atraso', () => {
    const d = dia(SATELITE, ['11:46:00', '13:00:00', '13:30:00', '18:30:00'], REGLAS);
    expect(marcaDe(d, 'entrada_jornada')).toBeNull();
    expect(d.retrasoMin).toBe(0);
    expect(d.revisar).toBe(true);
    expect(d.entradaTardia).toBe(false);
  });

  it('llega 11:46 y marca todo lo demas: la entrada es 11:46 y el resto cae en su lugar', () => {
    const d = dia(SATELITE, ['11:46:00', '13:00:00', '13:30:00', '18:30:00'], V3);
    expect(marcaDe(d, 'entrada_jornada')).toBe('11:46:00');
    expect(marcaDe(d, 'salida_descanso')).toBe('13:00:00');
    expect(marcaDe(d, 'entrada_descanso')).toBe('13:30:00');
    expect(marcaDe(d, 'salida_jornada')).toBe('18:30:00');
    expect(d.huerfanas).toEqual([]);
    expect(d.retrasoMin).toBe(151); // 156 tarde menos 5 de tolerancia
    expect(d.revisar).toBe(false);
    expect(d.entradaTardia).toBe(true);
  });

  it('llega despues del almuerzo, fuera de la ventana de entrada (14:33)', () => {
    const d = dia(SATELITE, ['14:33:00', '18:31:00'], V3);
    expect(marcaDe(d, 'entrada_jornada')).toBe('14:33:00');
    expect(marcaDe(d, 'salida_jornada')).toBe('18:31:00');
    expect(d.retrasoMin).toBe(318);
    expect(d.entradaTardia).toBe(true);
  });

  it('una sola marca a media manana es la entrada', () => {
    const d = dia(SATELITE, ['12:37:00'], V3);
    expect(marcaDe(d, 'entrada_jornada')).toBe('12:37:00');
    expect(marcaDe(d, 'salida_descanso')).toBeNull();
    expect(d.horasTrabajadas).toBe(0);
  });

  it('sabado corrido: llega 11:46 y sale 13:00', () => {
    const d = dia([{ inicio: '09:10', fin: '13:00' }], ['11:46:00', '13:00:00'], V3);
    expect(marcaDe(d, 'entrada_jornada')).toBe('11:46:00');
    expect(marcaDe(d, 'salida_jornada')).toBe('13:00:00');
    expect(d.huerfanas).toEqual([]);
  });

  it('una marca a la hora de salida o despues sigue siendo una salida: el dia va a revisar', () => {
    const d = dia([{ inicio: '09:10', fin: '13:00' }], ['13:00:00'], V3);
    expect(marcaDe(d, 'entrada_jornada')).toBeNull();
    expect(marcaDe(d, 'salida_jornada')).toBe('13:00:00');
    expect(d.revisar).toBe(true);
    expect(d.entradaTardia).toBe(false);
  });

  it('con la entrada marcada a su hora la regla no toca nada', () => {
    const con = dia(SATELITE, ['09:08:00', '13:02:00', '13:29:00', '18:35:00'], V3);
    const sin = dia(SATELITE, ['09:08:00', '13:02:00', '13:29:00', '18:35:00'], REGLAS);
    expect(con).toEqual(sin);
  });

  it('llegar antes de la hora no es una entrada tardia', () => {
    const d = dia(SATELITE, ['05:30:00', '18:30:00'], V3);
    expect(d.entradaTardia).toBe(false);
  });
});

describe('personal de confianza (ADR-116)', () => {
  const eventos = eventosDeSlots(SLOTS_V1, REGLAS);
  const base = { eventos, laborable: true, feriado: false, reglas: REGLAS };

  it('llega tarde y se va temprano: se ven las marcas y las horas, sin infracciones', () => {
    const d = calcularDia({ ...base, exento: true, marcas: [{ hora: '10:00:00' }, { hora: '16:00:00' }] });
    expect(d.eventos.find((e) => e.rol === 'entrada_jornada')?.marcaHora).toBe('10:00:00');
    expect(d.horasTrabajadas).toBe(6);
    expect(d.retrasoMin).toBe(0);
    expect(d.saleTempranoMin).toBe(0);
    expect(d.horasFaltantes).toBe(0);
    expect(d.revisar).toBe(false);
    expect(d.exento).toBe(true);
  });

  it('sin marcas no cuenta falta; a los demas si', () => {
    const exento = calcularDia({ ...base, exento: true, marcas: [] });
    const comun = calcularDia({ ...base, marcas: [] });
    expect(resumirPeriodo([exento]).faltas).toBe(0);
    expect(resumirPeriodo([exento]).diasLaborables).toBe(1);
    expect(resumirPeriodo([comun]).faltas).toBe(1);
  });
});
